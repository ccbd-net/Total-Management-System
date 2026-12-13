import type {
  User,
  Counter,
  Vehicle,
  RouteItem,
  Schedule,
  Booking,
  Reconciliation,
  AuditLog,
  SystemSettings,
  AnalyticsSummary,
  WeeklyTrendsSummary,
  Company,
  CompanyLoginConfig,
  Supervisor,
  Driver,
  FuelEntry,
  FuelSettings,
  SeatCapacity,
  TripChartTemplate,
  TripChartSection,
  SavedTripChart,
  SavedTripChartDraft,
  TripChartDateSummary,
  BulkChartTripEntry,
  BulkChartTripResponse,
  TripExpenseRecord,
  TripCustomExpenseItem,
  TripExpenseCategoryConfig,
  TripExpenseSplitValues,
  WaybillOfficePresetItem,
  WaybillCustomEntry,
  WaybillSettlementSummary,
  CompleteTripDetailResponse,
  AdminNote,
  AdminNoteCategory,
  AdminTodo,
  AdminTodoPriority,
  RouteTimeSchedule,
  RouteStoppageTime,
  RouteTimeStatus,
  TeamMessage,
  TeamMessagePriority,
  TeamMessageAttachment,
  TeamMessageAttachmentKind,
  RealtimePresenceUser,
  CounterDepartureLog,
  CounterDepartureStatus,
  CounterBookingTimingStat,
  DemoPortalConfig,
  DemoLoginSlot,
  DemoButtonInfo,
  SubscriptionInquiry,
  SubscriptionInquiryStatus,
} from '../types/index.ts';
import { browserDb } from './browserDb.ts';
import { sortVehiclesAscending } from '../utils/sortUtils.ts';
import {
  normalizeTripExpenseCategories,
  normalizeWaybillOfficePresets,
} from '../utils/tripCompleteness.ts';

const API_BASE = '/api';

function getAuthHeader(): Record<string, string> {
  const token = localStorage.getItem('zb_auth_token');
  const activeCompanyId = localStorage.getItem('zb_active_company_id');
  const headers: Record<string, string> = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (activeCompanyId) headers['x-company-id'] = activeCompanyId;
  return headers;
}

let activeRehydrateLock: Promise<boolean> | null = null;
let lastSyncTime = 0;

async function performVaultRehydration(): Promise<boolean> {
  if (activeRehydrateLock) {
    return activeRehydrateLock;
  }

  activeRehydrateLock = (async () => {
    try {
      const vault = await browserDb.getFullVault();
      if (!vault) return false;

      const hasData =
        (vault.companies?.length || 0) > 0 ||
        (vault.vehicles?.length || 0) > 0 ||
        (vault.counters?.length || 0) > 0 ||
        (vault.routes?.length || 0) > 0 ||
        (vault.schedules?.length || 0) > 0;

      if (!hasData) return false;

      const res = await fetch(`${API_BASE}/sync/rehydrate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeader(),
        },
        body: JSON.stringify({ vault }),
      });

      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data.restoredCount > 0) {
          browserDb.broadcastSync({ type: 'VAULT_REHYDRATED' });
        }
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      activeRehydrateLock = null;
    }
  })();

  return activeRehydrateLock;
}

async function fetchWithAutoRehydrate(url: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, init);
  if (res.status === 401) {
    const token = localStorage.getItem('zb_auth_token');
    if (token) {
      const rehydrated = await performVaultRehydration();
      if (rehydrated) {
        const retryHeaders = {
          ...(init?.headers || {}),
          ...getAuthHeader(),
        };
        return fetch(url, { ...init, headers: retryHeaders });
      }
    }
  }
  return res;
}

async function handleResponse<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errorMsg = data.error || data.message || `অনুরোধ ব্যর্থ হয়েছে (${res.status})`;
    const err = new Error(errorMsg) as any;
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data as T;
}

export const api = {
  // Vault Sync & Rehydration
  async ensureServerHydrated(forceCheck: boolean = false): Promise<boolean> {
    const now = Date.now();
    if (!forceCheck && now - lastSyncTime < 5000) {
      return false;
    }
    try {
      const res = await fetch(`${API_BASE}/sync/status`);
      if (!res.ok) return false;
      const status = await res.json();
      lastSyncTime = Date.now();
      if (Array.isArray(status.deletedCompanyIds) && status.deletedCompanyIds.length > 0) {
        await browserDb.purgeDeletedCompanies(status.deletedCompanyIds);
      }
      if (status.isEmptyFreshState) {
        return await performVaultRehydration();
      }
      return false;
    } catch {
      return false;
    }
  },

  async syncVaultSnapshot(options?: { force?: boolean }): Promise<void> {
    const token = localStorage.getItem('zb_auth_token');
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/sync/vault`, {
        headers: { ...getAuthHeader() },
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success && data.vault) {
        const serverHasData =
          (data.vault.companies?.length || 0) > 0 ||
          (data.vault.vehicles?.length || 0) > 0 ||
          (data.vault.schedules?.length || 0) > 0;
        const hasTombstones = (data.vault.deletedCompanyIds?.length || 0) > 0;

        if (serverHasData || options?.force || hasTombstones) {
          await browserDb.saveFullVault(data.vault);
          const validIds = (data.vault.companies || []).map((c: any) => c.id);
          const deletedIds = data.vault.deletedCompanyIds || [];
          await browserDb.purgeOrphanedRecords(validIds, deletedIds);
        }
      }
    } catch {}
  },

  // Auth & Company Portal
  async getCompanyPortal(slug: string): Promise<{
    company: Company;
    isDemoCompany?: boolean;
    demoConfig?: DemoPortalConfig;
    demoButtons?: DemoButtonInfo[];
  }> {
    await api.ensureServerHydrated();
    const res = await fetch(`${API_BASE}/auth/company-portal?slug=${encodeURIComponent(slug)}`);
    return handleResponse<{
      company: Company;
      isDemoCompany?: boolean;
      demoConfig?: DemoPortalConfig;
      demoButtons?: DemoButtonInfo[];
    }>(res);
  },

  async getPublicDemoPortal(): Promise<{
    config: DemoPortalConfig;
    demoAvailable: boolean;
    company?: { id: string; name: string; slug?: string; logoUrl?: string };
    buttons: DemoButtonInfo[];
  }> {
    await api.ensureServerHydrated();
    const res = await fetch(`${API_BASE}/public/demo-portal`);
    return handleResponse<{
      config: DemoPortalConfig;
      demoAvailable: boolean;
      company?: { id: string; name: string; slug?: string; logoUrl?: string };
      buttons: DemoButtonInfo[];
    }>(res);
  },

  async demoLogin(params: {
    companySlug?: string;
    slot: DemoLoginSlot;
  }): Promise<{ success: boolean; token: string; user: User; company?: Company }> {
    await api.ensureServerHydrated(true);
    const res = await fetch(`${API_BASE}/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const result = await handleResponse<{ success: boolean; token: string; user: User; company?: Company }>(res);
    if (result.success) {
      if (result.user?.companyId) {
        await browserDb.purgeOrphanedRecords([result.user.companyId], []).catch(() => {});
      }
      setTimeout(() => {
        api.syncVaultSnapshot({ force: true }).catch(() => {});
      }, 100);
    }
    return result;
  },

  async submitSubscriptionInquiry(params: {
    visitorName: string;
    companyName?: string;
    phone: string;
    whatsapp?: string;
    preferredPlan?: string;
    message?: string;
    sourceSlug?: string;
  }): Promise<{ success: boolean; inquiry: SubscriptionInquiry }> {
    const res = await fetch(`${API_BASE}/public/subscription-inquiry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return handleResponse<{ success: boolean; inquiry: SubscriptionInquiry }>(res);
  },

  async login(params: {
    identifier: string;
    secret: string;
    loginRoleGroup?: string;
    companySlug?: string;
    companyCode?: string;
  }): Promise<{ success: boolean; token: string; user: User; company?: Company }> {
    await api.ensureServerHydrated(true);
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const result = await handleResponse<{ success: boolean; token: string; user: User; company?: Company }>(res);
    if (result.success) {
      if (
        result.user?.companyId &&
        result.user?.role !== 'system_developer' &&
        result.user?.role !== 'super_admin'
      ) {
        await browserDb.purgeOrphanedRecords([result.user.companyId], []).catch(() => {});
      }
      setTimeout(() => {
        api.syncVaultSnapshot({ force: true }).catch(() => {});
      }, 100);
    }
    return result;
  },

  async updateOwnCredentials(params: {
    currentSecret?: string;
    currentPin?: string;
    newLoginId?: string;
    newEmail?: string;
    newPassword?: string;
    newPin?: string;
    disablePin?: boolean;
  }): Promise<{ success: boolean; token: string; user: User; message: string }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/auth/credentials`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(params),
    });
    const result = await handleResponse<{ success: boolean; token: string; user: User; message: string }>(res);
    if (result.success && result.token) {
      localStorage.setItem('zb_auth_token', result.token);
      api.syncVaultSnapshot({ force: true }).catch(() => {});
      browserDb.broadcastSync({ type: 'FORCE_REFRESH', companyId: result.user?.companyId });
    }
    return result;
  },

  async updateCompanyLoginSettings(data: {
    slug?: string;
    companyCode?: string;
    loginConfig?: Partial<CompanyLoginConfig>;
  }): Promise<{ success: boolean; company: Company; message: string }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/company/login-settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(data),
    });
    const result = await handleResponse<{ success: boolean; company: Company; message: string }>(res);
    if (result.success && result.company) {
      await browserDb.saveCompany(result.company, true);
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({ type: 'COMPANY_CHANGED', companyId: result.company.id });
    }
    return result;
  },

  async getMe(): Promise<{ user: User }> {
    await api.ensureServerHydrated();
    const res = await fetchWithAutoRehydrate(`${API_BASE}/auth/me`, {
      headers: { ...getAuthHeader() },
    });
    const result = await handleResponse<{ user: User }>(res);
    if (result.user) {
      api.syncVaultSnapshot().catch(() => {});
    }
    return result;
  },

  async logout(): Promise<void> {
    await fetch(`${API_BASE}/auth/logout`, {
      method: 'POST',
      headers: { ...getAuthHeader() },
    }).catch(() => {});
    localStorage.removeItem('zb_auth_token');
  },

  // Users
  async getUsers(): Promise<{ users: User[] }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/users`, {
      headers: { ...getAuthHeader() },
    });
    return handleResponse(res);
  },

  async createUser(data: any): Promise<{ success: boolean; user: User }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(data),
    });
    const result = await handleResponse<{ success: boolean; user: User }>(res);
    if (result.success) {
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  async updateUser(id: string, data: any): Promise<{ success: boolean; user: User }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/users/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(data),
    });
    const result = await handleResponse<{ success: boolean; user: User }>(res);
    if (result.success) {
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  async deleteUser(id: string): Promise<{ success: boolean; message: string }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/users/${id}`, {
      method: 'DELETE',
      headers: { ...getAuthHeader() },
    });
    const result = await handleResponse<{ success: boolean; message: string }>(res);
    if (result.success) {
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  // Counters
  async getCounters(): Promise<{ counters: (Counter & { assignedUsers?: any[] })[] }> {
    const activeCompanyId = localStorage.getItem('zb_active_company_id');
    try {
      const res = await fetchWithAutoRehydrate(`${API_BASE}/counters`, {
        headers: { ...getAuthHeader() },
      });
      const data = await handleResponse<{ counters: (Counter & { assignedUsers?: any[] })[] }>(res);
      if (data && data.counters && data.counters.length > 0) {
        browserDb.saveCounters(data.counters, activeCompanyId).catch(() => {});
      }
      return data;
    } catch (err) {
      const cached = await browserDb.getCounters(activeCompanyId);
      if (cached && cached.length > 0) {
        return { counters: cached };
      }
      throw err;
    }
  },

  async createCounter(
    data: Partial<Counter> & { lat?: number; lng?: number }
  ): Promise<{ success: boolean; counter: Counter }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/counters`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(data),
    });
    const result = await handleResponse<{ success: boolean; counter: Counter }>(res);
    if (result.success && result.counter) {
      const activeCompanyId = result.counter.companyId || localStorage.getItem('zb_active_company_id');
      const current = await browserDb.getCounters(activeCompanyId);
      await browserDb.saveCounters([...current.filter((c) => c.id !== result.counter.id), result.counter], activeCompanyId);
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({ type: 'COUNTER_UPDATED', companyId: activeCompanyId });
    }
    return result;
  },

  async updateCounter(
    id: string,
    data: Partial<Counter> & { lat?: number; lng?: number; clearCoords?: boolean }
  ): Promise<{ success: boolean; counter: Counter }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/counters/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(data),
    });
    const result = await handleResponse<{ success: boolean; counter: Counter }>(res);
    if (result.success && result.counter) {
      const activeCompanyId = result.counter.companyId || localStorage.getItem('zb_active_company_id');
      const current = await browserDb.getCounters(activeCompanyId);
      const updated = current.map((c) => (c.id === id ? { ...c, ...result.counter } : c));
      await browserDb.saveCounters(updated, activeCompanyId);
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({ type: 'COUNTER_UPDATED', companyId: activeCompanyId });
    }
    return result;
  },

  async saveCounterGeoEtas(
    items: Array<{
      counterId: string;
      estimatedMinutesFromOrigin: number;
      estimatedDistanceKm?: number;
    }>
  ): Promise<{ success: boolean; updatedCount: number; counters: Counter[] }> {
    const activeCompanyId = localStorage.getItem('zb_active_company_id');
    const res = await fetchWithAutoRehydrate(`${API_BASE}/counters/geo-etas`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify({ items }),
    });
    const result = await handleResponse<{ success: boolean; updatedCount: number; counters: Counter[] }>(res);
    if (result.success && Array.isArray(result.counters)) {
      await browserDb.saveCounters(result.counters, activeCompanyId);
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({ type: 'COUNTER_UPDATED', companyId: activeCompanyId });
    }
    return result;
  },

  async saveRouteCounterAssignments(
    routeId: string,
    counterIds: string[]
  ): Promise<{ success: boolean; counters: Counter[] }> {
    const activeCompanyId = localStorage.getItem('zb_active_company_id');
    const res = await fetchWithAutoRehydrate(`${API_BASE}/routes/${routeId}/counters`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify({ counterIds }),
    });
    const result = await handleResponse<{ success: boolean; counters: Counter[] }>(res);
    if (result.success && Array.isArray(result.counters)) {
      await browserDb.saveCounters(result.counters, activeCompanyId);
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({ type: 'COUNTER_UPDATED', companyId: activeCompanyId });
    }
    return result;
  },

  async deleteCounter(id: string): Promise<{ success: boolean; message: string }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/counters/${id}`, {
      method: 'DELETE',
      headers: { ...getAuthHeader() },
    });
    const result = await handleResponse<{ success: boolean; message: string }>(res);
    if (result.success) {
      const activeCompanyId = localStorage.getItem('zb_active_company_id');
      await browserDb.deleteCounter(id, activeCompanyId);
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({ type: 'COUNTER_UPDATED', companyId: activeCompanyId });
    }
    return result;
  },

  // Vehicles
  async getVehicles(): Promise<{ vehicles: Vehicle[] }> {
    const activeCompanyId = localStorage.getItem('zb_active_company_id');
    try {
      const res = await fetchWithAutoRehydrate(`${API_BASE}/vehicles`, {
        headers: { ...getAuthHeader() },
      });
      const data = await handleResponse<{ vehicles: Vehicle[] }>(res);
      const sorted = sortVehiclesAscending(data?.vehicles || []);
      if (sorted.length > 0) {
        browserDb.saveVehicles(sorted, activeCompanyId).catch(() => {});
      }
      return { ...data, vehicles: sorted };
    } catch (err) {
      const cached = await browserDb.getVehicles(activeCompanyId);
      if (cached && cached.length > 0) {
        return { vehicles: sortVehiclesAscending(cached) };
      }
      throw err;
    }
  },

  async createVehicle(data: Partial<Vehicle>): Promise<{
    success: boolean;
    vehicle: Vehicle;
    vehicles?: Vehicle[];
    createdCount?: number;
    skippedRegs?: string[];
  }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/vehicles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(data),
    });
    const result = await handleResponse<{
      success: boolean;
      vehicle: Vehicle;
      vehicles?: Vehicle[];
      createdCount?: number;
      skippedRegs?: string[];
    }>(res);
    const createdList = result.vehicles && result.vehicles.length > 0 ? result.vehicles : result.vehicle ? [result.vehicle] : [];
    if (result.success && createdList.length > 0) {
      const activeCompanyId = createdList[0].companyId || localStorage.getItem('zb_active_company_id');
      const current = await browserDb.getVehicles(activeCompanyId);
      const createdIds = new Set(createdList.map((v) => v.id));
      await browserDb.saveVehicles([...current.filter((v) => !createdIds.has(v.id)), ...createdList], activeCompanyId);
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({ type: 'VEHICLE_UPDATED', companyId: activeCompanyId });
    }
    return result;
  },

  async updateVehicle(id: string, data: Partial<Vehicle>): Promise<{ success: boolean; vehicle: Vehicle }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/vehicles/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(data),
    });
    const result = await handleResponse<{ success: boolean; vehicle: Vehicle }>(res);
    if (result.success && result.vehicle) {
      const activeCompanyId = result.vehicle.companyId || localStorage.getItem('zb_active_company_id');
      const current = await browserDb.getVehicles(activeCompanyId);
      const updated = current.map((v) => (v.id === id ? { ...v, ...result.vehicle } : v));
      await browserDb.saveVehicles(updated, activeCompanyId);
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({ type: 'VEHICLE_UPDATED', companyId: activeCompanyId });
    }
    return result;
  },

  async deleteVehicle(id: string): Promise<{ success: boolean; message: string }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/vehicles/${id}`, {
      method: 'DELETE',
      headers: { ...getAuthHeader() },
    });
    const result = await handleResponse<{ success: boolean; message: string }>(res);
    if (result.success) {
      const activeCompanyId = localStorage.getItem('zb_active_company_id');
      await browserDb.deleteVehicle(id, activeCompanyId);
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({ type: 'VEHICLE_UPDATED', companyId: activeCompanyId });
    }
    return result;
  },

  async getVehicleSeats(id: string): Promise<{
    vehicleId: string;
    regNo: string;
    seatCapacity: SeatCapacity;
    hasEngineCoverSeats?: boolean;
    effectiveSeatCapacity?: number;
    seats: string[];
  }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/vehicles/${id}/seats`, {
      headers: { ...getAuthHeader() },
    });
    return handleResponse(res);
  },

  // Supervisors (Strictly directory - NO LOGIN)
  async getSupervisors(): Promise<{ supervisors: Supervisor[] }> {
    const activeCompanyId = localStorage.getItem('zb_active_company_id');
    try {
      const res = await fetchWithAutoRehydrate(`${API_BASE}/supervisors`, {
        headers: { ...getAuthHeader() },
      });
      const data = await handleResponse<{ supervisors: Supervisor[] }>(res);
      if (data && data.supervisors && data.supervisors.length > 0) {
        browserDb.saveSupervisors(data.supervisors, activeCompanyId).catch(() => {});
      }
      return data;
    } catch (err) {
      const cached = await browserDb.getSupervisors(activeCompanyId);
      if (cached && cached.length > 0) {
        return { supervisors: cached };
      }
      throw err;
    }
  },

  async createSupervisor(data: { name: string; phone?: string; companyId?: string }): Promise<{
    success: boolean;
    supervisor: Supervisor;
    supervisors?: Supervisor[];
    createdCount?: number;
    skippedCount?: number;
  }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/supervisors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(data),
    });
    const result = await handleResponse<{
      success: boolean;
      supervisor: Supervisor;
      supervisors?: Supervisor[];
      createdCount?: number;
      skippedCount?: number;
    }>(res);
    const createdList = result.supervisors?.length
      ? result.supervisors
      : result.supervisor
      ? [result.supervisor]
      : [];
    if (result.success && createdList.length > 0) {
      const activeCompanyId = createdList[0].companyId || localStorage.getItem('zb_active_company_id');
      const current = await browserDb.getSupervisors(activeCompanyId);
      const createdIds = new Set(createdList.map((s) => s.id));
      await browserDb.saveSupervisors(
        [...current.filter((s) => !createdIds.has(s.id)), ...createdList],
        activeCompanyId
      );
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  async updateSupervisor(id: string, data: Partial<Supervisor>): Promise<{ success: boolean; supervisor: Supervisor }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/supervisors/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(data),
    });
    const result = await handleResponse<{ success: boolean; supervisor: Supervisor }>(res);
    if (result.success) {
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  async deleteSupervisor(id: string): Promise<{ success: boolean; message: string }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/supervisors/${id}`, {
      method: 'DELETE',
      headers: { ...getAuthHeader() },
    });
    const result = await handleResponse<{ success: boolean; message: string }>(res);
    if (result.success) {
      const activeCompanyId = localStorage.getItem('zb_active_company_id');
      await browserDb.deleteSupervisor(id, activeCompanyId);
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  // Drivers (Strictly name directory - NO LOGIN)
  async getDrivers(): Promise<{ drivers: Driver[] }> {
    const activeCompanyId = localStorage.getItem('zb_active_company_id');
    try {
      const res = await fetchWithAutoRehydrate(`${API_BASE}/drivers`, {
        headers: { ...getAuthHeader() },
      });
      const data = await handleResponse<{ drivers: Driver[] }>(res);
      if (data && data.drivers && data.drivers.length > 0) {
        browserDb.saveDrivers(data.drivers, activeCompanyId).catch(() => {});
      }
      return data;
    } catch (err) {
      const cached = await browserDb.getDrivers(activeCompanyId);
      if (cached && cached.length > 0) {
        return { drivers: cached };
      }
      throw err;
    }
  },

  async createDriver(data: { name: string; phone?: string; companyId?: string }): Promise<{
    success: boolean;
    driver: Driver;
    drivers?: Driver[];
    createdCount?: number;
    skippedCount?: number;
  }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/drivers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(data),
    });
    const result = await handleResponse<{
      success: boolean;
      driver: Driver;
      drivers?: Driver[];
      createdCount?: number;
      skippedCount?: number;
    }>(res);
    const createdList = result.drivers?.length
      ? result.drivers
      : result.driver
      ? [result.driver]
      : [];
    if (result.success && createdList.length > 0) {
      const activeCompanyId = createdList[0].companyId || localStorage.getItem('zb_active_company_id');
      const current = await browserDb.getDrivers(activeCompanyId);
      const createdIds = new Set(createdList.map((d) => d.id));
      await browserDb.saveDrivers(
        [...current.filter((d) => !createdIds.has(d.id)), ...createdList],
        activeCompanyId
      );
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  async updateDriver(id: string, data: Partial<Driver>): Promise<{ success: boolean; driver: Driver }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/drivers/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(data),
    });
    const result = await handleResponse<{ success: boolean; driver: Driver }>(res);
    if (result.success) {
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  async deleteDriver(id: string): Promise<{ success: boolean; message: string }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/drivers/${id}`, {
      method: 'DELETE',
      headers: { ...getAuthHeader() },
    });
    const result = await handleResponse<{ success: boolean; message: string }>(res);
    if (result.success) {
      const activeCompanyId = localStorage.getItem('zb_active_company_id');
      await browserDb.deleteDriver(id, activeCompanyId);
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  // Companies
  async getPublicCompanies(): Promise<{ companies: Partial<Company>[] }> {
    await api.ensureServerHydrated();
    try {
      const res = await fetch(`${API_BASE}/companies/public`);
      const data = await handleResponse<{ companies: Partial<Company>[] }>(res);
      if ((!data.companies || data.companies.length === 0)) {
        const cached = await browserDb.getCompanies();
        if (cached.length > 0) {
          const restored = await performVaultRehydration();
          if (restored) {
            const retryRes = await fetch(`${API_BASE}/companies/public`);
            return handleResponse(retryRes);
          }
          return { companies: cached };
        }
      }
      return data;
    } catch (err) {
      const cached = await browserDb.getCompanies();
      if (cached.length > 0) {
        return { companies: cached };
      }
      throw err;
    }
  },

  async getCompanies(): Promise<{ companies: Company[] }> {
    try {
      const res = await fetchWithAutoRehydrate(`${API_BASE}/companies`, {
        headers: { ...getAuthHeader() },
      });
      const data = await handleResponse<{ companies: Company[] }>(res);
      if (data.companies && data.companies.length > 0) {
        browserDb.saveCompanies(data.companies, false).catch(() => {});
        return data;
      }

      // Server returned empty list: check whether server is truly fresh or companies were intentionally deleted
      let serverIsFresh = false;
      try {
        const statusRes = await fetch(`${API_BASE}/sync/status`);
        if (statusRes.ok) {
          const st = await statusRes.json();
          if (Array.isArray(st.deletedCompanyIds) && st.deletedCompanyIds.length > 0) {
            await browserDb.purgeDeletedCompanies(st.deletedCompanyIds);
          }
          serverIsFresh = Boolean(st.isEmptyFreshState);
        }
      } catch {}

      if (!serverIsFresh) {
        await browserDb.saveCompanies([], false).catch(() => {});
        return { companies: [] };
      }

      // Only rehydrate if server is truly fresh AND local vault has non-deleted companies
      const cached = await browserDb.getCompanies();
      if (cached && cached.length > 0) {
        const rehydrated = await performVaultRehydration();
        if (rehydrated) {
          const retryRes = await fetch(`${API_BASE}/companies`, {
            headers: { ...getAuthHeader() },
          });
          const retryData = await handleResponse<{ companies: Company[] }>(retryRes);
          browserDb.saveCompanies(retryData.companies || [], false).catch(() => {});
          return retryData;
        }
        return { companies: cached };
      }

      await browserDb.saveCompanies([], false).catch(() => {});
      return data;
    } catch (err) {
      const cached = await browserDb.getCompanies();
      if (cached && cached.length > 0) {
        return { companies: cached };
      }
      throw err;
    }
  },

  async createCompany(data: any): Promise<{ success: boolean; company: Company }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/companies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(data),
    });
    const result = await handleResponse<{ success: boolean; company: Company }>(res);
    if (result.success && result.company) {
      await browserDb.saveCompany(result.company, true);
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  async updateCompany(id: string, data: any): Promise<{ success: boolean; company: Company }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/companies/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(data),
    });
    const result = await handleResponse<{ success: boolean; company: Company }>(res);
    if (result.success && result.company) {
      await browserDb.saveCompany(result.company, true);
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  async getCompanyStats(id: string): Promise<{
    success: boolean;
    company: { id: string; name: string };
    stats: Record<string, number>;
  }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/companies/${id}/stats`, {
      headers: { ...getAuthHeader() },
    });
    return handleResponse(res);
  },

  async deleteCompany(id: string): Promise<{
    success: boolean;
    message: string;
    deletedId?: string;
    deletedName?: string;
    removedCount?: number;
  }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/companies/${id}`, {
      method: 'DELETE',
      headers: { ...getAuthHeader() },
    });
    const result = await handleResponse<{
      success: boolean;
      message: string;
      deletedId?: string;
      deletedName?: string;
      removedCount?: number;
    }>(res);
    if (result.success) {
      await browserDb.deleteCompany(id);
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({ type: 'COMPANY_CHANGED', companyId: id });
    }
    return result;
  },

  async cleanupOrphans(): Promise<{ serverRemoved: number; browserRemoved: number }> {
    let serverRemoved = 0;
    try {
      const res = await fetchWithAutoRehydrate(`${API_BASE}/sync/cleanup-orphans`, {
        method: 'POST',
        headers: { ...getAuthHeader() },
      });
      const data = await handleResponse<{ success: boolean; removedCount: number }>(res);
      serverRemoved = data.removedCount || 0;
    } catch {}

    let browserRemoved = 0;
    try {
      const res = await fetch(`${API_BASE}/sync/vault`, {
        headers: { ...getAuthHeader() },
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.success && data.vault) {
          const validIds = (data.vault.companies || []).map((c: any) => c.id);
          const deletedIds = data.vault.deletedCompanyIds || [];
          const purgeRes = await browserDb.purgeOrphanedRecords(validIds, deletedIds);
          browserRemoved = purgeRes.removedCount;
          await browserDb.saveFullVault(data.vault);
        }
      }
    } catch {}

    browserDb.broadcastSync({ type: 'VAULT_REHYDRATED' });
    return { serverRemoved, browserRemoved };
  },

  async saveToLocalStorage(): Promise<Awaited<ReturnType<typeof browserDb.getLocalStorageStats>>> {
    let savedFromServer = false;
    try {
      const res = await fetch(`${API_BASE}/sync/vault`, {
        headers: { ...getAuthHeader() },
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.success && data.vault) {
          const validIds = (data.vault.companies || []).map((c: any) => c.id);
          const deletedIds = data.vault.deletedCompanyIds || [];
          await browserDb.saveFullVault(data.vault);
          await browserDb.purgeOrphanedRecords(validIds, deletedIds);
          savedFromServer = true;
        }
      }
    } catch {}

    if (!savedFromServer) {
      const existing = await browserDb.getFullVault();
      if (existing) {
        await browserDb.saveFullVault(existing);
      }
    }

    return browserDb.getLocalStorageStats();
  },

  async exportFullBackup(): Promise<any> {
    try {
      const res = await fetch(`${API_BASE}/sync/vault`, {
        headers: { ...getAuthHeader() },
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.success && data.vault) {
          return {
            ...data.vault,
            exportedAt: new Date().toISOString(),
          };
        }
      }
    } catch {}

    const localVault = await browserDb.getFullVault();
    return {
      ...(localVault || {}),
      exportedAt: new Date().toISOString(),
    };
  },

  async restoreFullBackup(vault: any): Promise<{ restoredCompanies: number; totalRestored: number }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/sync/restore-backup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify({ vault }),
    });
    const result = await handleResponse<{ success: boolean; restoredCompanies: number; totalRestored: number }>(res);
    if (result.success) {
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({ type: 'VAULT_REHYDRATED' });
    }
    return {
      restoredCompanies: result.restoredCompanies || 0,
      totalRestored: result.totalRestored || 0,
    };
  },

  // Routes
  async getRoutes(): Promise<{ routes: RouteItem[] }> {
    const activeCompanyId = localStorage.getItem('zb_active_company_id');
    try {
      const res = await fetchWithAutoRehydrate(`${API_BASE}/routes`, {
        headers: { ...getAuthHeader() },
      });
      const data = await handleResponse<{ routes: RouteItem[] }>(res);
      if (data && data.routes && data.routes.length > 0) {
        browserDb.saveRoutes(data.routes, activeCompanyId).catch(() => {});
      }
      return data;
    } catch (err) {
      const cached = await browserDb.getRoutes(activeCompanyId);
      if (cached && cached.length > 0) {
        return { routes: cached };
      }
      throw err;
    }
  },

  async createRoute(data: Partial<RouteItem>): Promise<{ success: boolean; route: RouteItem }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/routes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(data),
    });
    const result = await handleResponse<{ success: boolean; route: RouteItem }>(res);
    if (result.success && result.route) {
      const activeCompanyId = result.route.companyId || localStorage.getItem('zb_active_company_id');
      const current = await browserDb.getRoutes(activeCompanyId);
      await browserDb.saveRoutes([...current.filter((r) => r.id !== result.route.id), result.route], activeCompanyId);
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({ type: 'ROUTE_UPDATED', companyId: activeCompanyId });
    }
    return result;
  },

  async updateRoute(id: string, data: Partial<RouteItem>): Promise<{ success: boolean; route: RouteItem }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/routes/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(data),
    });
    const result = await handleResponse<{ success: boolean; route: RouteItem }>(res);
    if (result.success && result.route) {
      const activeCompanyId = result.route.companyId || localStorage.getItem('zb_active_company_id');
      const current = await browserDb.getRoutes(activeCompanyId);
      const updated = current.map((r) => (r.id === id ? { ...r, ...result.route } : r));
      await browserDb.saveRoutes(updated, activeCompanyId);
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({ type: 'ROUTE_UPDATED', companyId: activeCompanyId });
    }
    return result;
  },

  async deleteRoute(id: string): Promise<{ success: boolean; message: string }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/routes/${id}`, {
      method: 'DELETE',
      headers: { ...getAuthHeader() },
    });
    const result = await handleResponse<{ success: boolean; message: string }>(res);
    if (result.success) {
      const activeCompanyId = localStorage.getItem('zb_active_company_id');
      await browserDb.deleteRoute(id, activeCompanyId);
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({ type: 'ROUTE_UPDATED', companyId: activeCompanyId });
    }
    return result;
  },

  // Schedules
  async getSchedules(params?: {
    date?: string;
    exactDateOnly?: boolean;
    startDate?: string;
    endDate?: string;
    direction?: string;
    vehicleId?: string;
    supervisor?: string;
    ownerName?: string;
  }): Promise<{ schedules: Schedule[] }> {
    const activeCompanyId = localStorage.getItem('zb_active_company_id');
    const searchParams = new URLSearchParams();
    if (params?.date) searchParams.set('date', params.date);
    if (params?.exactDateOnly) searchParams.set('exactDateOnly', 'true');
    if (params?.startDate) searchParams.set('startDate', params.startDate);
    if (params?.endDate) searchParams.set('endDate', params.endDate);
    if (params?.direction) searchParams.set('direction', params.direction);
    if (params?.vehicleId) searchParams.set('vehicleId', params.vehicleId);
    if (params?.supervisor) searchParams.set('supervisor', params.supervisor);
    if (params?.ownerName) searchParams.set('ownerName', params.ownerName);

    try {
      const res = await fetchWithAutoRehydrate(`${API_BASE}/schedules?${searchParams.toString()}`, {
        headers: { ...getAuthHeader() },
      });
      const data = await handleResponse<{ schedules: Schedule[] }>(res);
      if (data && data.schedules && data.schedules.length > 0) {
        browserDb.saveSchedules(data.schedules, activeCompanyId).catch(() => {});
      }
      return data;
    } catch (err) {
      const cached = await browserDb.getSchedules(activeCompanyId, params?.date, params?.direction);
      if (cached && cached.length > 0) {
        return { schedules: cached };
      }
      throw err;
    }
  },

  async getScheduleDetails(id: string): Promise<{ schedule: Schedule; bookings: Booking[]; validSeats: string[] }> {
    const activeCompanyId = localStorage.getItem('zb_active_company_id');
    try {
      const res = await fetchWithAutoRehydrate(`${API_BASE}/schedules/${id}`, {
        headers: { ...getAuthHeader() },
      });
      const data = await handleResponse<{ schedule: Schedule; bookings: Booking[]; validSeats: string[] }>(res);
      if (data?.schedule) {
        browserDb.saveSchedule(data.schedule, false).catch(() => {});
      }
      if (data?.bookings && data.bookings.length > 0) {
        browserDb.saveBookings(data.bookings, activeCompanyId, false).catch(() => {});
      }
      return data;
    } catch (err) {
      const allSchedules = await browserDb.getSchedules(activeCompanyId);
      const schedule = allSchedules.find((s) => s.id === id);
      if (schedule) {
        const bookings = await browserDb.getBookings(activeCompanyId, undefined, id);
        return { schedule, bookings, validSeats: [] };
      }
      throw err;
    }
  },

  async createSchedule(data: any): Promise<{ success: boolean; schedule: Schedule }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/schedules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(data),
    });
    const result = await handleResponse<{ success: boolean; schedule: Schedule }>(res);
    if (result.success && result.schedule) {
      await browserDb.saveSchedule(result.schedule, true);
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  async updateSchedule(id: string, data: any): Promise<{ success: boolean; schedule: Schedule }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/schedules/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(data),
    });
    const result = await handleResponse<{ success: boolean; schedule: Schedule }>(res);
    if (result.success && result.schedule) {
      await browserDb.saveSchedule(result.schedule, true);
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  async updateScheduleStatus(id: string, status: 'scheduled' | 'running' | 'completed' | 'cancelled'): Promise<{ success: boolean; schedule: Schedule }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/schedules/${id}/status`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify({ status }),
    });
    const result = await handleResponse<{ success: boolean; schedule: Schedule }>(res);
    if (result.success && result.schedule) {
      await browserDb.saveSchedule(result.schedule, true);
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  async updateScheduleCheckerCounts(
    id: string,
    data: { checkerCounterSeats: number; checkerRoadSeats: number }
  ): Promise<{ success: boolean; schedule: Schedule }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/schedules/${id}/checker-counts`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(data),
    });
    const result = await handleResponse<{ success: boolean; schedule: Schedule }>(res);
    if (result.success && result.schedule) {
      await browserDb.saveSchedule(result.schedule, true);
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  async deleteSchedule(
    id: string,
    force: boolean = false
  ): Promise<{ success: boolean; removedBookingsCount?: number; message: string }> {
    const activeCompanyId = localStorage.getItem('zb_active_company_id');
    const qs = force ? '?force=true' : '';
    const res = await fetchWithAutoRehydrate(`${API_BASE}/schedules/${id}${qs}`, {
      method: 'DELETE',
      headers: { ...getAuthHeader() },
    });
    const result = await handleResponse<{
      success: boolean;
      removedBookingsCount?: number;
      message: string;
    }>(res);
    if (result.success) {
      await browserDb.deleteSchedule(id, activeCompanyId);
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({ type: 'SCHEDULE_DELETED', companyId: activeCompanyId, entityId: id });
    }
    return result;
  },

  async purgeSchedulesBeforeDate(params: {
    cutoffDate: string;
    dryRun?: boolean;
    includeBookings?: boolean;
    includeReconciliations?: boolean;
    includeSavedCharts?: boolean;
    includeTripExpenses?: boolean;
    includeFuelEntries?: boolean;
  }): Promise<{
    success: boolean;
    cutoffDate: string;
    dryRun: boolean;
    preservedAfterCount: number;
    preservedUpCount: number;
    preservedDownCount: number;
    deleted: {
      schedules: number;
      upTrips: number;
      downTrips: number;
      bookings: number;
      reconciliations: number;
      savedCharts: number;
      tripExpenses: number;
      fuelEntries: number;
    };
  }> {
    const activeCompanyId = localStorage.getItem('zb_active_company_id');
    const res = await fetchWithAutoRehydrate(`${API_BASE}/schedules/purge-before-date`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(params),
    });
    const result = await handleResponse<{
      success: boolean;
      cutoffDate: string;
      dryRun: boolean;
      preservedAfterCount: number;
      preservedUpCount: number;
      preservedDownCount: number;
      deleted: {
        schedules: number;
        upTrips: number;
        downTrips: number;
        bookings: number;
        reconciliations: number;
        savedCharts: number;
        tripExpenses: number;
        fuelEntries: number;
      };
    }>(res);
    if (result.success && !result.dryRun) {
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({ type: 'SCHEDULE_DELETED', companyId: activeCompanyId });
      browserDb.broadcastSync({ type: 'TRIP_CHART_UPDATED', companyId: activeCompanyId });
    }
    return result;
  },

  async forwardUpSchedules(data: {
    sourceDate: string;
    targetDate: string;
    scheduleIds?: string[];
  }): Promise<{
    success: boolean;
    createdSchedules: Schedule[];
    createdCount: number;
    skippedCount: number;
  }> {
    const activeCompanyId = localStorage.getItem('zb_active_company_id');
    const res = await fetchWithAutoRehydrate(`${API_BASE}/schedules/forward-up`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(data),
    });
    const result = await handleResponse<{
      success: boolean;
      createdSchedules: Schedule[];
      createdCount: number;
      skippedCount: number;
    }>(res);
    if (result.success && result.createdSchedules && result.createdSchedules.length > 0) {
      const existing = await browserDb.getSchedules(activeCompanyId);
      const createdIds = new Set(result.createdSchedules.map((s) => s.id));
      await browserDb.saveSchedules(
        [...existing.filter((s) => !createdIds.has(s.id)), ...result.createdSchedules],
        activeCompanyId
      );
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({
        type: 'SCHEDULE_CREATED',
        companyId: activeCompanyId,
      });
    }
    return result;
  },

  async getTripChartTemplate(): Promise<{ success: boolean; template: TripChartTemplate }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/trip-chart-template`, {
      headers: { ...getAuthHeader() },
    });
    return handleResponse<{ success: boolean; template: TripChartTemplate }>(res);
  },

  async saveTripChartTemplate(
    sections: TripChartSection[]
  ): Promise<{ success: boolean; template: TripChartTemplate }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/trip-chart-template`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify({ sections }),
    });
    const result = await handleResponse<{ success: boolean; template: TripChartTemplate }>(res);
    if (result.success) {
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  async getSavedTripCharts(): Promise<{
    success: boolean;
    charts: SavedTripChart[];
    summaries: TripChartDateSummary[];
  }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/trip-charts`, {
      headers: { ...getAuthHeader() },
    });
    return handleResponse(res);
  },

  async getSavedTripChartByDate(date: string): Promise<{
    success: boolean;
    chart: SavedTripChart | null;
  }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/trip-charts/${encodeURIComponent(date)}`, {
      headers: { ...getAuthHeader() },
    });
    return handleResponse(res);
  },

  async saveTripChartForDate(
    date: string,
    payload: {
      title?: string;
      sections: TripChartSection[];
      drafts: Record<string, SavedTripChartDraft>;
      createdCount?: number;
    }
  ): Promise<{ success: boolean; chart: SavedTripChart }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/trip-charts/${encodeURIComponent(date)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(payload),
    });
    const result = await handleResponse<{ success: boolean; chart: SavedTripChart }>(res);
    if (result.success) {
      const activeCompanyId = localStorage.getItem('zb_active_company_id');
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({ type: 'TRIP_CHART_UPDATED', companyId: activeCompanyId });
    }
    return result;
  },

  async deleteSavedTripChart(
    date: string,
    options?: { deleteSchedules?: boolean }
  ): Promise<{
    success: boolean;
    deletedChart: boolean;
    deletedSchedulesCount: number;
    skippedBookedCount: number;
  }> {
    const qs = options?.deleteSchedules ? '?deleteSchedules=true' : '';
    const res = await fetchWithAutoRehydrate(`${API_BASE}/trip-charts/${encodeURIComponent(date)}${qs}`, {
      method: 'DELETE',
      headers: { ...getAuthHeader() },
    });
    const result = await handleResponse<{
      success: boolean;
      deletedChart: boolean;
      deletedSchedulesCount: number;
      skippedBookedCount: number;
    }>(res);
    if (result.success) {
      const activeCompanyId = localStorage.getItem('zb_active_company_id');
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({ type: 'TRIP_CHART_UPDATED', companyId: activeCompanyId });
      if (result.deletedSchedulesCount > 0) {
        browserDb.broadcastSync({ type: 'SCHEDULE_DELETED', companyId: activeCompanyId });
      }
    }
    return result;
  },

  async createSchedulesBulkChart(data: {
    date: string;
    entries: BulkChartTripEntry[];
  }): Promise<BulkChartTripResponse> {
    const activeCompanyId = localStorage.getItem('zb_active_company_id');
    const res = await fetchWithAutoRehydrate(`${API_BASE}/schedules/bulk-chart`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(data),
    });
    const result = await handleResponse<BulkChartTripResponse>(res);
    if (result.success && result.createdSchedules && result.createdSchedules.length > 0) {
      const existing = await browserDb.getSchedules(activeCompanyId);
      const createdIds = new Set(result.createdSchedules.map((s) => s.id));
      await browserDb.saveSchedules(
        [...existing.filter((s) => !createdIds.has(s.id)), ...result.createdSchedules],
        activeCompanyId
      );
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({
        type: 'SCHEDULE_CREATED',
        companyId: activeCompanyId,
      });
    }
    return result;
  },

  // Trip Database & Reports
  async getTripDatabaseReport(params?: {
    startDate?: string;
    endDate?: string;
    date?: string;
    vehicleId?: string;
    counterId?: string;
    direction?: string;
  }): Promise<{
    trips: Array<{
      serial: number;
      scheduleId: string;
      tripNo: string;
      date: string;
      departureTime: string;
      vehicleId: string;
      vehicleRegNo: string;
      routeName: string;
      direction: 'UP' | 'DOWN';
      directionLabel: string;
      supervisor: string;
      supervisorPhone: string;
      bookedSeatsCount: number;
      seatAmount?: number;
      cargoAmount?: number;
      totalAmount: number;
      fare: number;
      isNightHold: boolean;
      reconciled: boolean;
    }>;
    summary: {
      totalTrips: number;
      totalSeats: number;
      totalSeatAmount?: number;
      totalCargoAmount?: number;
      totalAmount: number;
    };
  }> {
    const searchParams = new URLSearchParams();
    if (params?.startDate) searchParams.set('startDate', params.startDate);
    if (params?.endDate) searchParams.set('endDate', params.endDate);
    if (params?.date) searchParams.set('date', params.date);
    if (params?.vehicleId) searchParams.set('vehicleId', params.vehicleId);
    if (params?.counterId) searchParams.set('counterId', params.counterId);
    if (params?.direction) searchParams.set('direction', params.direction);

    const res = await fetchWithAutoRehydrate(`${API_BASE}/reports/trip-database?${searchParams.toString()}`, {
      headers: { ...getAuthHeader() },
    });
    return handleResponse(res);
  },

  // Bookings
  async createBooking(data: {
    scheduleId: string;
    counterId?: string;
    passengerName: string;
    passengerPhone: string;
    boardingPoint: string;
    destination: string;
    seatNumbers: string[];
    grossSeatFare?: number;
    seatFare?: number;
    cargoFare?: number;
    manualFare?: number;
    totalFare?: number;
    farePerSeat?: number;
  }): Promise<{ success: boolean; message: string; booking: Booking; schedule: Schedule }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(data),
    });
    const result = await handleResponse<{ success: boolean; message: string; booking: Booking; schedule: Schedule }>(res);
    if (result.success) {
      if (result.booking) {
        await browserDb.saveBooking(result.booking, false);
      }
      if (result.schedule) {
        await browserDb.saveSchedule(result.schedule, false);
      }
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({
        type: 'BOOKING_CREATED',
        companyId: result.booking?.companyId || result.schedule?.companyId,
        entityId: result.booking?.id,
      });
    }
    return result;
  },

  async updateBooking(
    bookingId: string,
    data: {
      counterId?: string;
      passengerName: string;
      passengerPhone: string;
      boardingPoint: string;
      destination: string;
      seatNumbers: string[];
      grossSeatFare?: number;
      seatFare?: number;
      cargoFare?: number;
      manualFare?: number;
      totalFare?: number;
      farePerSeat?: number;
    }
  ): Promise<{ success: boolean; message: string; booking: Booking; schedule: Schedule }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/bookings/${bookingId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(data),
    });
    const result = await handleResponse<{ success: boolean; message: string; booking: Booking; schedule: Schedule }>(res);
    if (result.success) {
      if (result.booking) {
        await browserDb.saveBooking(result.booking, false);
      }
      if (result.schedule) {
        await browserDb.saveSchedule(result.schedule, false);
      }
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({
        type: 'BOOKING_UPDATED',
        companyId: result.booking?.companyId || result.schedule?.companyId,
        entityId: result.booking?.id,
      });
    }
    return result;
  },

  async cancelBooking(bookingId: string): Promise<{ success: boolean; message: string; booking: Booking }> {
    const activeCompanyId = localStorage.getItem('zb_active_company_id');
    const res = await fetchWithAutoRehydrate(`${API_BASE}/bookings/${bookingId}/cancel`, {
      method: 'POST',
      headers: { ...getAuthHeader() },
    });
    const result = await handleResponse<{ success: boolean; message: string; booking: Booking }>(res);
    if (result.success) {
      await browserDb.cancelBooking(bookingId, activeCompanyId);
      if (result.booking?.scheduleId) {
        try {
          const schedRes = await api.getScheduleDetails(result.booking.scheduleId);
          if (schedRes?.schedule) {
            await browserDb.saveSchedule(schedRes.schedule, false);
          }
        } catch {}
      }
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({
        type: 'BOOKING_CANCELLED',
        companyId: activeCompanyId,
        entityId: bookingId,
      });
    }
    return result;
  },

  async recordTicketPrint(bookingId: string): Promise<{ success: boolean; booking: Booking }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/bookings/${bookingId}/print`, {
      method: 'POST',
      headers: { ...getAuthHeader() },
    });
    return handleResponse(res);
  },

  async getBookings(params?: {
    scheduleId?: string;
    ticketNo?: string;
    counterId?: string;
    phone?: string;
    date?: string;
  }): Promise<{ bookings: Booking[] }> {
    const activeCompanyId = localStorage.getItem('zb_active_company_id');
    const searchParams = new URLSearchParams();
    if (params?.scheduleId) searchParams.set('scheduleId', params.scheduleId);
    if (params?.ticketNo) searchParams.set('ticketNo', params.ticketNo);
    if (params?.counterId) searchParams.set('counterId', params.counterId);
    if (params?.phone) searchParams.set('phone', params.phone);
    if (params?.date) searchParams.set('date', params.date);

    try {
      const res = await fetchWithAutoRehydrate(`${API_BASE}/bookings?${searchParams.toString()}`, {
        headers: { ...getAuthHeader() },
      });
      const data = await handleResponse<{ bookings: Booking[] }>(res);
      if (data && data.bookings && data.bookings.length > 0) {
        browserDb.saveBookings(data.bookings, activeCompanyId).catch(() => {});
      }
      return data;
    } catch (err) {
      const cached = await browserDb.getBookings(activeCompanyId, params?.date, params?.scheduleId);
      if (cached && cached.length > 0) {
        return { bookings: cached };
      }
      throw err;
    }
  },

  // Reconciliations
  async getReconciliationCandidates(date: string): Promise<{
    date: string;
    pairs: any[];
    existingReconciliations: Reconciliation[];
  }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/reconciliations/candidates?date=${date}`, {
      headers: { ...getAuthHeader() },
    });
    return handleResponse(res);
  },

  async saveReconciliation(data: {
    operationalDate: string;
    vehicleId: string;
    upTripId?: string;
    downTripId?: string;
    notes?: string;
  }): Promise<{ success: boolean; reconciliation: Reconciliation }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/reconciliations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(data),
    });
    const result = await handleResponse<{ success: boolean; reconciliation: Reconciliation }>(res);
    if (result.success) {
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  async batchReconcile(operationalDate: string): Promise<{ success: boolean; count: number }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/reconciliations/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify({ operationalDate }),
    });
    const result = await handleResponse<{ success: boolean; count: number }>(res);
    if (result.success) {
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  async getReconciliations(date?: string): Promise<{ reconciliations: Reconciliation[] }> {
    const url = date ? `${API_BASE}/reconciliations?date=${date}` : `${API_BASE}/reconciliations`;
    const res = await fetchWithAutoRehydrate(url, {
      headers: { ...getAuthHeader() },
    });
    return handleResponse(res);
  },

  // Trip Expenses & 100% Complete Trip Detail
  async getTripExpenses(params?: {
    date?: string;
    startDate?: string;
    endDate?: string;
  }): Promise<{ success: boolean; expenses: TripExpenseRecord[] }> {
    const activeCompanyId = localStorage.getItem('zb_active_company_id');
    const qs = new URLSearchParams();
    if (params?.date) qs.set('date', params.date);
    if (params?.startDate) qs.set('startDate', params.startDate);
    if (params?.endDate) qs.set('endDate', params.endDate);
    const queryStr = qs.toString();
    const url = queryStr ? `${API_BASE}/trip-expenses?${queryStr}` : `${API_BASE}/trip-expenses`;

    try {
      const res = await fetchWithAutoRehydrate(url, {
        headers: { ...getAuthHeader() },
      });
      return await handleResponse<{ success: boolean; expenses: TripExpenseRecord[] }>(res);
    } catch (err) {
      const vault = await browserDb.getFullVault().catch(() => null);
      const cached = activeCompanyId && vault?.tripExpenses?.[activeCompanyId]
        ? vault.tripExpenses[activeCompanyId]
        : [];
      if (cached.length > 0) {
        const filtered = cached.filter((e) => {
          if (params?.date) return e.operationalDate === params.date;
          if (params?.startDate && e.operationalDate < params.startDate) return false;
          if (params?.endDate && e.operationalDate > params.endDate) return false;
          return true;
        });
        return { success: true, expenses: filtered };
      }
      throw err;
    }
  },

  async getTripExpenseCategories(): Promise<{ success: boolean; categories: TripExpenseCategoryConfig[] }> {
    const activeCompanyId = localStorage.getItem('zb_active_company_id');
    try {
      const res = await fetchWithAutoRehydrate(`${API_BASE}/trip-expense-categories`, {
        headers: { ...getAuthHeader() },
      });
      const data = await handleResponse<{ success: boolean; categories: TripExpenseCategoryConfig[] }>(res);
      return {
        ...data,
        categories: normalizeTripExpenseCategories(data?.categories),
      };
    } catch (err) {
      const vault = await browserDb.getFullVault().catch(() => null);
      const cachedCats =
        (activeCompanyId && vault?.companySettings?.[activeCompanyId]?.tripExpenseCategories) ||
        vault?.settings?.tripExpenseCategories;
      if (cachedCats && cachedCats.length > 0) {
        return { success: true, categories: normalizeTripExpenseCategories(cachedCats) };
      }
      throw err;
    }
  },

  async saveTripExpenseCategories(
    categories: TripExpenseCategoryConfig[]
  ): Promise<{ success: boolean; categories: TripExpenseCategoryConfig[] }> {
    const activeCompanyId = localStorage.getItem('zb_active_company_id');
    const res = await fetchWithAutoRehydrate(`${API_BASE}/trip-expense-categories`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify({ categories }),
    });
    const result = await handleResponse<{ success: boolean; categories: TripExpenseCategoryConfig[] }>(res);
    if (result.success) {
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({
        type: 'TRIP_EXPENSE_UPDATED',
        companyId: activeCompanyId,
      });
    }
    return result;
  },

  async getWaybillPresets(): Promise<{ success: boolean; presets: WaybillOfficePresetItem[] }> {
    const activeCompanyId = localStorage.getItem('zb_active_company_id');
    try {
      const res = await fetchWithAutoRehydrate(`${API_BASE}/waybill-presets`, {
        headers: { ...getAuthHeader() },
      });
      const data = await handleResponse<{ success: boolean; presets: WaybillOfficePresetItem[] }>(res);
      return {
        ...data,
        presets: normalizeWaybillOfficePresets(data?.presets),
      };
    } catch (err) {
      const vault = await browserDb.getFullVault().catch(() => null);
      const cachedPresets =
        (activeCompanyId && vault?.companySettings?.[activeCompanyId]?.waybillOfficePresets) ||
        vault?.settings?.waybillOfficePresets;
      if (cachedPresets && cachedPresets.length > 0) {
        return { success: true, presets: normalizeWaybillOfficePresets(cachedPresets) };
      }
      throw err;
    }
  },

  async saveWaybillPresets(
    presets: WaybillOfficePresetItem[]
  ): Promise<{ success: boolean; presets: WaybillOfficePresetItem[] }> {
    const activeCompanyId = localStorage.getItem('zb_active_company_id');
    const res = await fetchWithAutoRehydrate(`${API_BASE}/waybill-presets`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify({ presets }),
    });
    const result = await handleResponse<{ success: boolean; presets: WaybillOfficePresetItem[] }>(res);
    if (result.success) {
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({
        type: 'TRIP_EXPENSE_UPDATED',
        companyId: activeCompanyId,
      });
    }
    return result;
  },

  async saveTripExpense(data: {
    id?: string;
    operationalDate: string;
    vehicleId?: string;
    vehicleRegNo: string;
    supervisor?: string;
    upTripId?: string;
    downTripId?: string;
    reconciliationId?: string;
    upExpenses?: TripExpenseSplitValues;
    downExpenses?: TripExpenseSplitValues;
    upCustomExpenses?: TripCustomExpenseItem[];
    downCustomExpenses?: TripCustomExpenseItem[];
    lockedUpKeys?: string[];
    lockedDownKeys?: string[];
    officeCreditItems?: WaybillCustomEntry[];
    officeDebitItems?: WaybillCustomEntry[];
    waybillSummary?: WaybillSettlementSummary;
    tollExpense?: number;
    driverAllowance?: number;
    supervisorAllowance?: number;
    helperAllowance?: number;
    maintenanceExpense?: number;
    customExpenses?: TripCustomExpenseItem[];
    notes?: string;
  }): Promise<{ success: boolean; expense: TripExpenseRecord }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/trip-expenses`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(data),
    });
    const result = await handleResponse<{ success: boolean; expense: TripExpenseRecord }>(res);
    if (result.success) {
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({
        type: 'TRIP_EXPENSE_UPDATED',
        companyId: result.expense?.companyId || localStorage.getItem('zb_active_company_id'),
        entityId: result.expense?.id,
      });
    }
    return result;
  },

  async deleteTripExpense(id: string): Promise<{ success: boolean; message: string }> {
    const activeCompanyId = localStorage.getItem('zb_active_company_id');
    const res = await fetchWithAutoRehydrate(`${API_BASE}/trip-expenses/${id}`, {
      method: 'DELETE',
      headers: { ...getAuthHeader() },
    });
    const result = await handleResponse<{ success: boolean; message: string }>(res);
    if (result.success) {
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({
        type: 'TRIP_EXPENSE_UPDATED',
        companyId: activeCompanyId,
        entityId: id,
      });
    }
    return result;
  },

  async getCompleteTripDetail(params: {
    operationalDate: string;
    vehicleId?: string;
    vehicleRegNo: string;
    upTripId?: string;
    downTripId?: string;
  }): Promise<CompleteTripDetailResponse> {
    const qs = new URLSearchParams();
    qs.set('operationalDate', params.operationalDate);
    qs.set('vehicleRegNo', params.vehicleRegNo);
    if (params.vehicleId) qs.set('vehicleId', params.vehicleId);
    if (params.upTripId) qs.set('upTripId', params.upTripId);
    if (params.downTripId) qs.set('downTripId', params.downTripId);

    const res = await fetchWithAutoRehydrate(`${API_BASE}/trips/complete-detail?${qs.toString()}`, {
      headers: { ...getAuthHeader() },
    });
    return handleResponse<CompleteTripDetailResponse>(res);
  },

  // Audit Logs
  async getAuditLogs(params?: { actionType?: string; limit?: number }): Promise<{ auditLogs: AuditLog[] }> {
    const searchParams = new URLSearchParams();
    if (params?.actionType) searchParams.set('actionType', params.actionType);
    if (params?.limit) searchParams.set('limit', String(params.limit));

    const res = await fetchWithAutoRehydrate(`${API_BASE}/audit-logs?${searchParams.toString()}`, {
      headers: { ...getAuthHeader() },
    });
    return handleResponse(res);
  },

  // Analytics
  async getAnalyticsSummary(
    dateOrParams?:
      | string
      | { date?: string; period?: 'last' | 'date' | 'month'; month?: string }
  ): Promise<AnalyticsSummary & { date: string }> {
    const qs = new URLSearchParams();
    if (typeof dateOrParams === 'string') {
      if (dateOrParams) qs.set('date', dateOrParams);
    } else if (dateOrParams) {
      if (dateOrParams.date) qs.set('date', dateOrParams.date);
      if (dateOrParams.period) qs.set('period', dateOrParams.period);
      if (dateOrParams.month) qs.set('month', dateOrParams.month);
    }
    const queryStr = qs.toString();
    const url = queryStr
      ? `${API_BASE}/analytics/summary?${queryStr}`
      : `${API_BASE}/analytics/summary`;
    const res = await fetchWithAutoRehydrate(url, {
      headers: { ...getAuthHeader() },
    });
    return handleResponse(res);
  },

  async getWeeklyTrends(params?: {
    startDate?: string;
    endDate?: string;
    date?: string;
  }): Promise<WeeklyTrendsSummary> {
    const activeCompanyId = localStorage.getItem('zb_active_company_id');
    const qs = new URLSearchParams();
    if (params?.startDate) qs.set('startDate', params.startDate);
    if (params?.endDate) qs.set('endDate', params.endDate);
    if (params?.date) qs.set('date', params.date);
    const queryStr = qs.toString();
    const url = queryStr ? `${API_BASE}/analytics/weekly-trends?${queryStr}` : `${API_BASE}/analytics/weekly-trends`;

    try {
      const res = await fetchWithAutoRehydrate(url, {
        headers: { ...getAuthHeader() },
      });
      return await handleResponse<WeeklyTrendsSummary>(res);
    } catch (err) {
      // Offline / IndexedDB fallback calculation
      const [bookings, fuelEntries] = await Promise.all([
        browserDb.getBookings(activeCompanyId).catch(() => []),
        browserDb.getFuelEntries(activeCompanyId).catch(() => []),
      ]);

      const BN_DAYS_SHORT = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'];
      const BN_DAYS_FULL = ['রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার', 'শনিবার'];

      const addDays = (base: string, offset: number) => {
        const p = base.split('-').map(Number);
        const d = new Date(Date.UTC(p[0], (p[1] || 1) - 1, p[2] || 1));
        d.setUTCDate(d.getUTCDate() + offset);
        return d.toISOString().split('T')[0];
      };

      const getSatStart = (anchor: string) => {
        const p = anchor.split('-').map(Number);
        const d = new Date(Date.UTC(p[0], (p[1] || 1) - 1, p[2] || 1));
        const diff = (d.getUTCDay() + 1) % 7;
        d.setUTCDate(d.getUTCDate() - diff);
        return d.toISOString().split('T')[0];
      };

      const anchor = params?.date || new Date(Date.now() + 6 * 3600 * 1000).toISOString().split('T')[0];
      const start = params?.startDate || getSatStart(anchor);
      const end = params?.endDate || addDays(start, 6);

      const dateList: string[] = [];
      for (let i = 0; i < 14; i++) {
        const cur = addDays(start, i);
        dateList.push(cur);
        if (cur >= end) break;
      }

      const activeBookings = bookings.filter((b) => b.status === 'booked');
      const days = dateList.map((dStr) => {
        const p = dStr.split('-').map(Number);
        const dt = new Date(Date.UTC(p[0], (p[1] || 1) - 1, p[2] || 1));
        const dayIdx = dt.getUTCDay();

        const dayBookings = activeBookings.filter((b) => b.tripDate === dStr);
        const ticketSalesAmount = dayBookings.reduce((sum, b) => sum + (Number(b.totalFare) || 0), 0);
        const ticketsCount = dayBookings.length;
        const seatsSold = dayBookings.reduce((sum, b) => sum + (Number(b.totalSeats) || 0), 0);

        const dayFuel = fuelEntries.filter((f) => f.date === dStr);
        const fuelExpenseAmount = Math.round(
          dayFuel.reduce((sum, f) => sum + (Number(f.totalCost) || 0), 0) * 100
        ) / 100;
        const fuelLiters = Math.round(
          dayFuel.reduce((sum, f) => sum + (Number(f.actualFuelLiters) || 0), 0) * 100
        ) / 100;

        return {
          date: dStr,
          dayShortBn: BN_DAYS_SHORT[dayIdx] || '',
          dayFullBn: BN_DAYS_FULL[dayIdx] || '',
          ticketSalesAmount,
          ticketsCount,
          seatsSold,
          fuelExpenseAmount,
          fuelLiters,
          netBalance: Math.round((ticketSalesAmount - fuelExpenseAmount) * 100) / 100,
        };
      });

      const totalTicketSales = days.reduce((s, d) => s + d.ticketSalesAmount, 0);
      const totalFuelExpense = Math.round(days.reduce((s, d) => s + d.fuelExpenseAmount, 0) * 100) / 100;
      const totalTicketsCount = days.reduce((s, d) => s + d.ticketsCount, 0);
      const totalSeatsSold = days.reduce((s, d) => s + d.seatsSold, 0);
      const totalFuelLiters = Math.round(days.reduce((s, d) => s + d.fuelLiters, 0) * 100) / 100;
      const totalNetBalance = Math.round((totalTicketSales - totalFuelExpense) * 100) / 100;
      const fuelToSalesRatio =
        totalTicketSales > 0 ? Math.round((totalFuelExpense / totalTicketSales) * 1000) / 10 : 0;

      if (bookings.length > 0 || fuelEntries.length > 0) {
        return {
          startDate: start,
          endDate: dateList[dateList.length - 1] || end,
          days,
          totals: {
            totalTicketSales,
            totalFuelExpense,
            totalNetBalance,
            totalTicketsCount,
            totalSeatsSold,
            totalFuelLiters,
            fuelToSalesRatio,
          },
        };
      }
      throw err;
    }
  },

  // AI Daily Summary
  async getAiDailySummary(date?: string): Promise<{
    success: boolean;
    source: string;
    date: string;
    summary: string;
    stats: { trips: number; seats: number; revenue: number };
  }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/ai/daily-summary`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify({ date }),
    });
    return handleResponse(res);
  },

  // Settings
  async getSettings(): Promise<{ settings: SystemSettings }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/settings`, {
      headers: { ...getAuthHeader() },
    });
    return handleResponse(res);
  },

  async updateSettings(settings: Partial<SystemSettings>): Promise<{ success: boolean; settings: SystemSettings }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(settings),
    });
    const result = await handleResponse<{ success: boolean; settings: SystemSettings }>(res);
    if (result.success) {
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  // Fuel Management (ফুয়েল লগ)
  async getFuelSettings(): Promise<{ success: boolean; settings: FuelSettings }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/fuel/settings`, {
      headers: { ...getAuthHeader() },
    });
    return handleResponse(res);
  },

  async saveFuelSettings(settings: FuelSettings): Promise<{ success: boolean; settings: FuelSettings }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/fuel/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(settings),
    });
    const result = await handleResponse<{ success: boolean; settings: FuelSettings }>(res);
    if (result.success) {
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  async getFuelEntries(params?: {
    date?: string;
    startDate?: string;
    endDate?: string;
    search?: string;
  }): Promise<{ success: boolean; entries: FuelEntry[] }> {
    const activeCompanyId = localStorage.getItem('zb_active_company_id');
    const query = new URLSearchParams();
    if (params?.date) query.set('date', params.date);
    if (params?.startDate) query.set('startDate', params.startDate);
    if (params?.endDate) query.set('endDate', params.endDate);
    if (params?.search) query.set('search', params.search);
    const qs = query.toString();
    const url = qs ? `${API_BASE}/fuel/entries?${qs}` : `${API_BASE}/fuel/entries`;
    try {
      const res = await fetchWithAutoRehydrate(url, {
        headers: { ...getAuthHeader() },
      });
      const data = await handleResponse<{ success: boolean; entries: FuelEntry[] }>(res);
      if (data && data.entries && data.entries.length > 0) {
        browserDb.saveFuelEntries(data.entries, activeCompanyId).catch(() => {});
      }
      return data;
    } catch (err) {
      const cached = await browserDb.getFuelEntries(activeCompanyId);
      if (cached && cached.length > 0) {
        return { success: true, entries: cached };
      }
      throw err;
    }
  },

  async createFuelEntry(entry: Partial<FuelEntry>): Promise<{ success: boolean; entry: FuelEntry }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/fuel/entries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(entry),
    });
    const result = await handleResponse<{ success: boolean; entry: FuelEntry }>(res);
    if (result.success && result.entry) {
      const activeCompanyId = result.entry.companyId || localStorage.getItem('zb_active_company_id');
      const current = await browserDb.getFuelEntries(activeCompanyId);
      await browserDb.saveFuelEntries([result.entry, ...current.filter((f) => f.id !== result.entry.id)], activeCompanyId, true);
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({ type: 'FUEL_ENTRY_CREATED', companyId: activeCompanyId, entityId: result.entry.id });
    }
    return result;
  },

  async updateFuelEntry(id: string, entry: Partial<FuelEntry>): Promise<{ success: boolean; entry: FuelEntry }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/fuel/entries/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(entry),
    });
    const result = await handleResponse<{ success: boolean; entry: FuelEntry }>(res);
    if (result.success) {
      const activeCompanyId = result.entry?.companyId || localStorage.getItem('zb_active_company_id');
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({ type: 'FUEL_ENTRY_CREATED', companyId: activeCompanyId, entityId: id });
    }
    return result;
  },

  async deleteFuelEntry(id: string): Promise<{ success: boolean }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/fuel/entries/${id}`, {
      method: 'DELETE',
      headers: { ...getAuthHeader() },
    });
    const result = await handleResponse<{ success: boolean }>(res);
    if (result.success) {
      const activeCompanyId = localStorage.getItem('zb_active_company_id');
      await browserDb.deleteFuelEntry(id, activeCompanyId);
      await api.syncVaultSnapshot({ force: true });
      browserDb.broadcastSync({ type: 'FUEL_ENTRY_CREATED', companyId: activeCompanyId, entityId: id });
    }
    return result;
  },

  async uploadBrandIcon(imageDataUrl: string): Promise<{ success: boolean; version: number; logoUrl: string }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/brand/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify({ imageDataUrl }),
    });
    return handleResponse<{ success: boolean; version: number; logoUrl: string }>(res);
  },

  async resetBrandIcon(): Promise<{ success: boolean; version: number; logoUrl: string }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/brand/reset`, {
      method: 'POST',
      headers: { ...getAuthHeader() },
    });
    return handleResponse<{ success: boolean; version: number; logoUrl: string }>(res);
  },

  async uploadCompanyLogo(
    imageDataUrl: string
  ): Promise<{ success: boolean; logoUrl: string; logoVersion?: string; company?: any }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/company/logo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify({ imageDataUrl }),
    });
    return handleResponse<{ success: boolean; logoUrl: string; logoVersion?: string; company?: any }>(res);
  },

  async resetCompanyLogo(): Promise<{ success: boolean; logoUrl: string; company?: any }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/company/logo/reset`, {
      method: 'POST',
      headers: { ...getAuthHeader() },
    });
    return handleResponse<{ success: boolean; logoUrl: string; company?: any }>(res);
  },

  // Admin & Developer Notepad & To-Do List
  async getAdminNotes(): Promise<{ success: boolean; notes: AdminNote[] }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/admin-notes`, {
      headers: { ...getAuthHeader() },
    });
    return handleResponse<{ success: boolean; notes: AdminNote[] }>(res);
  },

  async createAdminNote(payload: {
    title: string;
    content: string;
    category?: AdminNoteCategory;
    isPinned?: boolean;
    isLocked?: boolean;
  }): Promise<{ success: boolean; note: AdminNote }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/admin-notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(payload),
    });
    const result = await handleResponse<{ success: boolean; note: AdminNote }>(res);
    if (result.success) {
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  async updateAdminNote(
    id: string,
    payload: {
      title?: string;
      content?: string;
      category?: AdminNoteCategory;
      isPinned?: boolean;
      isLocked?: boolean;
    }
  ): Promise<{ success: boolean; note: AdminNote }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/admin-notes/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(payload),
    });
    const result = await handleResponse<{ success: boolean; note: AdminNote }>(res);
    if (result.success) {
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  async deleteAdminNote(id: string): Promise<{ success: boolean }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/admin-notes/${id}`, {
      method: 'DELETE',
      headers: { ...getAuthHeader() },
    });
    const result = await handleResponse<{ success: boolean }>(res);
    if (result.success) {
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  async getAdminTodos(): Promise<{ success: boolean; todos: AdminTodo[] }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/admin-todos`, {
      headers: { ...getAuthHeader() },
    });
    return handleResponse<{ success: boolean; todos: AdminTodo[] }>(res);
  },

  async createAdminTodo(payload: {
    title: string;
    notes?: string;
    priority?: AdminTodoPriority;
    dueDate?: string;
    isPinned?: boolean;
  }): Promise<{ success: boolean; todo: AdminTodo }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/admin-todos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(payload),
    });
    const result = await handleResponse<{ success: boolean; todo: AdminTodo }>(res);
    if (result.success) {
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  async updateAdminTodo(
    id: string,
    payload: {
      title?: string;
      notes?: string;
      priority?: AdminTodoPriority;
      dueDate?: string;
      isCompleted?: boolean;
      isPinned?: boolean;
    }
  ): Promise<{ success: boolean; todo: AdminTodo }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/admin-todos/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(payload),
    });
    const result = await handleResponse<{ success: boolean; todo: AdminTodo }>(res);
    if (result.success) {
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  async deleteAdminTodo(id: string): Promise<{ success: boolean }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/admin-todos/${id}`, {
      method: 'DELETE',
      headers: { ...getAuthHeader() },
    });
    const result = await handleResponse<{ success: boolean }>(res);
    if (result.success) {
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  // Route & Bus Time Management Database
  async getTimeSchedules(): Promise<{ success: boolean; schedules: RouteTimeSchedule[] }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/time-schedules`, {
      headers: { ...getAuthHeader() },
    });
    return handleResponse<{ success: boolean; schedules: RouteTimeSchedule[] }>(res);
  },

  async createTimeSchedule(payload: {
    routeId?: string;
    routeName: string;
    direction: 'UP' | 'DOWN';
    departureTime: string;
    coachLabel?: string;
    vehicleRegNo?: string;
    totalDurationMinutes?: number;
    delayMinutes?: number;
    status?: RouteTimeStatus;
    delayReason?: string;
    stoppages?: Array<Partial<RouteStoppageTime>>;
    isActive?: boolean;
  }): Promise<{ success: boolean; schedule: RouteTimeSchedule }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/time-schedules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(payload),
    });
    const result = await handleResponse<{ success: boolean; schedule: RouteTimeSchedule }>(res);
    if (result.success) {
      browserDb.broadcastSync({ type: 'TIME_SCHEDULE_UPDATED', companyId: result.schedule.companyId });
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  async updateTimeSchedule(
    id: string,
    payload: {
      routeId?: string;
      routeName?: string;
      direction?: 'UP' | 'DOWN';
      departureTime?: string;
      coachLabel?: string;
      vehicleRegNo?: string;
      totalDurationMinutes?: number;
      delayMinutes?: number;
      status?: RouteTimeStatus;
      delayReason?: string;
      stoppages?: Array<Partial<RouteStoppageTime>>;
      isActive?: boolean;
    }
  ): Promise<{ success: boolean; schedule: RouteTimeSchedule }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/time-schedules/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(payload),
    });
    const result = await handleResponse<{ success: boolean; schedule: RouteTimeSchedule }>(res);
    if (result.success) {
      browserDb.broadcastSync({ type: 'TIME_SCHEDULE_UPDATED', companyId: result.schedule.companyId });
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  async deleteTimeSchedule(id: string): Promise<{ success: boolean }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/time-schedules/${id}`, {
      method: 'DELETE',
      headers: { ...getAuthHeader() },
    });
    const result = await handleResponse<{ success: boolean }>(res);
    if (result.success) {
      browserDb.broadcastSync({ type: 'TIME_SCHEDULE_UPDATED', companyId: localStorage.getItem('zb_active_company_id') || undefined });
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  async seedTimeSchedulesFromRoutes(): Promise<{
    success: boolean;
    createdCount: number;
    schedules: RouteTimeSchedule[];
  }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/time-schedules/seed-from-routes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify({}),
    });
    const result = await handleResponse<{
      success: boolean;
      createdCount: number;
      schedules: RouteTimeSchedule[];
    }>(res);
    if (result.success) {
      browserDb.broadcastSync({ type: 'TIME_SCHEDULE_UPDATED', companyId: localStorage.getItem('zb_active_company_id') || undefined });
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  // Counter Departure Now-Time Database
  async getCounterDepartures(params?: {
    date?: string;
    vehicleRegNo?: string;
    scheduleId?: string;
    direction?: 'UP' | 'DOWN';
  }): Promise<{
    success: boolean;
    logs: CounterDepartureLog[];
    bookingStats?: Record<string, CounterBookingTimingStat>;
  }> {
    const qs = new URLSearchParams();
    if (params?.date) qs.set('date', params.date);
    if (params?.vehicleRegNo) qs.set('vehicleRegNo', params.vehicleRegNo);
    if (params?.scheduleId) qs.set('scheduleId', params.scheduleId);
    if (params?.direction) qs.set('direction', params.direction);
    const qStr = qs.toString();
    const res = await fetchWithAutoRehydrate(
      qStr ? `${API_BASE}/counter-departures?${qStr}` : `${API_BASE}/counter-departures`,
      { headers: { ...getAuthHeader() } }
    );
    return handleResponse<{
      success: boolean;
      logs: CounterDepartureLog[];
      bookingStats?: Record<string, CounterBookingTimingStat>;
    }>(res);
  },

  async recordCounterDeparture(payload: {
    date?: string;
    scheduleId: string;
    counterId: string;
    actualDepartureTime?: string;
    status?: CounterDepartureStatus;
    note?: string;
    broadcastToChat?: boolean;
  }): Promise<{ success: boolean; log: CounterDepartureLog; isUpdate: boolean }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/counter-departures`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(payload),
    });
    const result = await handleResponse<{ success: boolean; log: CounterDepartureLog; isUpdate: boolean }>(res);
    if (result.success) {
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  async deleteCounterDeparture(id: string): Promise<{ success: boolean }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/counter-departures/${id}`, {
      method: 'DELETE',
      headers: { ...getAuthHeader() },
    });
    const result = await handleResponse<{ success: boolean }>(res);
    if (result.success) {
      await api.syncVaultSnapshot({ force: true });
    }
    return result;
  },

  // Unified Real-Time Group Messaging
  async getTeamMessages(
    since?: string
  ): Promise<{ success: boolean; messages: TeamMessage[]; onlineUsers: RealtimePresenceUser[] }> {
    const qs = since ? `?since=${encodeURIComponent(since)}` : '';
    const res = await fetchWithAutoRehydrate(`${API_BASE}/team-messages${qs}`, {
      headers: { ...getAuthHeader() },
    });
    return handleResponse<{
      success: boolean;
      messages: TeamMessage[];
      onlineUsers: RealtimePresenceUser[];
    }>(res);
  },

  async uploadTeamChatFile(input: {
    file?: File;
    fileName?: string;
    mimeType?: string;
    base64Data?: string;
    kind?: TeamMessageAttachmentKind;
    chartDate?: string;
  }): Promise<{ success: boolean; attachment: TeamMessageAttachment }> {
    const MAX_BYTES = 5 * 1024 * 1024;
    let fileName = input.fileName || input.file?.name || 'attachment';
    let mimeType = (input.mimeType || input.file?.type || '').toLowerCase();
    let dataBase64 = input.base64Data || '';

    if (input.file) {
      if (input.file.size <= 0) {
        throw new Error('খালি ফাইল আপলোড করা যাবে না।');
      }
      if (input.file.size > MAX_BYTES) {
        throw new Error('ফাইলের সাইজ সর্বোচ্চ ৫ MB এর মধ্যে হতে হবে।');
      }
      if (!mimeType) {
        const lower = input.file.name.toLowerCase();
        if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) mimeType = 'image/jpeg';
        else if (lower.endsWith('.png')) mimeType = 'image/png';
        else if (lower.endsWith('.pdf')) mimeType = 'application/pdf';
      }
      dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('ফাইল পড়া যায়নি।'));
        reader.readAsDataURL(input.file!);
      });
    }

    if (!['image/jpeg', 'image/png', 'application/pdf'].includes(mimeType)) {
      throw new Error('শুধুমাত্র JPG, PNG অথবা PDF ফাইল আপলোড করা যাবে।');
    }
    if (!dataBase64) {
      throw new Error('ফাইলের ডাটা পাওয়া যায়নি।');
    }

    const res = await fetchWithAutoRehydrate(`${API_BASE}/team-messages/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify({
        fileName,
        mimeType,
        dataBase64,
        kind: input.kind,
        chartDate: input.chartDate,
      }),
    });
    return handleResponse<{ success: boolean; attachment: TeamMessageAttachment }>(res);
  },

  async sendTeamMessage(payload: {
    id?: string;
    text?: string;
    priority?: TeamMessagePriority;
    isPinned?: boolean;
    routeId?: string;
    routeName?: string;
    tripTime?: string;
    attachment?: TeamMessageAttachment;
  }): Promise<{ success: boolean; message: TeamMessage }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/team-messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(payload),
    });
    const result = await handleResponse<{ success: boolean; message: TeamMessage }>(res);
    if (result.success) {
      browserDb.broadcastSync({ type: 'TEAM_MESSAGE_UPDATED', companyId: result.message.companyId });
    }
    return result;
  },

  async pinTeamMessage(id: string, isPinned?: boolean): Promise<{ success: boolean; message: TeamMessage }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/team-messages/${id}/pin`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify({ isPinned }),
    });
    const result = await handleResponse<{ success: boolean; message: TeamMessage }>(res);
    if (result.success) {
      browserDb.broadcastSync({ type: 'TEAM_MESSAGE_UPDATED', companyId: result.message.companyId });
    }
    return result;
  },

  async prunePreviousDateMessages(): Promise<{
    success: boolean;
    cutoffDate: string;
    deletedCount: number;
    remainingCount: number;
  }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/team-messages/previous-dates`, {
      method: 'DELETE',
      headers: { ...getAuthHeader() },
    });
    const result = await handleResponse<{
      success: boolean;
      cutoffDate: string;
      deletedCount: number;
      remainingCount: number;
    }>(res);
    if (result.success) {
      browserDb.broadcastSync({
        type: 'TEAM_MESSAGE_UPDATED',
        companyId: localStorage.getItem('zb_active_company_id') || undefined,
      });
    }
    return result;
  },

  async deleteTeamMessage(id: string): Promise<{ success: boolean }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/team-messages/${id}`, {
      method: 'DELETE',
      headers: { ...getAuthHeader() },
    });
    const result = await handleResponse<{ success: boolean }>(res);
    if (result.success) {
      browserDb.broadcastSync({ type: 'TEAM_MESSAGE_UPDATED', companyId: localStorage.getItem('zb_active_company_id') || undefined });
    }
    return result;
  },

  // System Developer: Demo Portal Config & Subscription Lead Inbox
  async getDemoPortalConfig(): Promise<{ config: DemoPortalConfig; unreadCount: number }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/demo-portal/config`, {
      headers: { ...getAuthHeader() },
    });
    return handleResponse<{ config: DemoPortalConfig; unreadCount: number }>(res);
  },

  async updateDemoPortalConfig(
    patch: Partial<DemoPortalConfig>
  ): Promise<{ success: boolean; config: DemoPortalConfig }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/demo-portal/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify(patch),
    });
    return handleResponse<{ success: boolean; config: DemoPortalConfig }>(res);
  },

  async seedDemoCompany(): Promise<{
    success: boolean;
    company?: Company;
    buttons: DemoButtonInfo[];
  }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/demo-portal/seed`, {
      method: 'POST',
      headers: { ...getAuthHeader() },
    });
    return handleResponse<{ success: boolean; company?: Company; buttons: DemoButtonInfo[] }>(res);
  },

  async getSubscriptionInquiries(): Promise<{
    inquiries: SubscriptionInquiry[];
    newCount: number;
  }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/subscription-inquiries`, {
      headers: { ...getAuthHeader() },
    });
    return handleResponse<{ inquiries: SubscriptionInquiry[]; newCount: number }>(res);
  },

  async updateSubscriptionInquiryStatus(
    id: string,
    status: SubscriptionInquiryStatus
  ): Promise<{ success: boolean; inquiry: SubscriptionInquiry }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/subscription-inquiries/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
      body: JSON.stringify({ status }),
    });
    return handleResponse<{ success: boolean; inquiry: SubscriptionInquiry }>(res);
  },

  async deleteSubscriptionInquiry(id: string): Promise<{ success: boolean }> {
    const res = await fetchWithAutoRehydrate(`${API_BASE}/subscription-inquiries/${id}`, {
      method: 'DELETE',
      headers: { ...getAuthHeader() },
    });
    return handleResponse<{ success: boolean }>(res);
  },
};
