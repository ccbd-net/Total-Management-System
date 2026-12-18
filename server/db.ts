import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type {
  User,
  UserRole,
  Counter,
  Vehicle,
  RouteItem,
  Schedule,
  Booking,
  Reconciliation,
  AuditLog,
  SystemSettings,
  Company,
  CompanyLoginConfig,
  Supervisor,
  Driver,
  FuelEntry,
  FuelSettings,
  TripChartTemplate,
  TripChartSection,
  TripChartRow,
  SavedTripChart,
  SavedTripChartDraft,
  TripExpenseRecord,
  TripCustomExpenseItem,
  TripExpenseCategoryConfig,
  TripExpenseSplitValues,
  WaybillOfficePresetItem,
  WaybillCustomEntry,
  WaybillSettlementSummary,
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
  CounterGeoPoint,
  CounterRouteMeta,
  CounterDepartureLog,
  CounterDepartureStatus,
  DemoPortalConfig,
  DemoLoginSlot,
  DemoButtonInfo,
  SubscriptionInquiry,
  SubscriptionInquiryStatus,
} from '../src/types/index.ts';
import { getDhakaDateKeyFromIso } from '../src/utils/departureTiming.ts';
import {
  DEFAULT_TRIP_EXPENSE_CATEGORIES,
  normalizeTripExpenseCategories,
  normalizeWaybillOfficePresets,
} from '../src/utils/tripCompleteness.ts';
import { generateValidSeatList } from '../src/utils/seatPlan.ts';
import { isSqlConfigured } from '../src/db/index.ts';
import {
  getRemoteSqlRevision,
  loadFullSnapshotFromSql,
  persistFullSnapshotToSql,
  saveBrandAssetsToSql,
  getSqlSyncState,
  markSqlStateLoaded,
} from '../src/db/postgresStore.ts';
import {
  readBrandAssetsAsBase64Map,
  restoreBrandAssetsFromBase64Map,
} from './brandAssets.ts';
export { generateValidSeatList };

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
export const DEV_NOTES_SCOPE = '__system_developer__';

export type StoredUser = User & {
  uid?: string;
  pinHash: string;
  pinSalt: string;
  passwordHash?: string;
  passwordSalt?: string;
};

export type StoredCompany = Company & {
  adminPinHash: string;
  adminPinSalt: string;
};

export interface DatabaseSchema {
  companies: StoredCompany[];
  deletedCompanyIds?: string[];
  users: StoredUser[];
  supervisors: Supervisor[];
  drivers: Driver[];
  counters: Counter[];
  vehicles: Vehicle[];
  routes: RouteItem[];
  schedules: Schedule[];
  bookings: Booking[];
  reconciliations: Reconciliation[];
  auditLogs: AuditLog[];
  settings: SystemSettings;
  companySettings?: Record<string, SystemSettings>;
  fuelEntries?: FuelEntry[];
  fuelSettings?: Record<string, FuelSettings>;
  tripChartTemplates?: Record<string, TripChartTemplate>;
  savedTripCharts?: Record<string, SavedTripChart[]>;
  tripExpenses?: Record<string, TripExpenseRecord[]>;
  adminNotes?: Record<string, AdminNote[]>;
  adminTodos?: Record<string, AdminTodo[]>;
  routeTimeSchedules?: Record<string, RouteTimeSchedule[]>;
  teamMessages?: Record<string, TeamMessage[]>;
  counterGeoMeta?: Record<string, Record<string, CounterGeoPoint>>;
  counterRouteMeta?: Record<string, Record<string, CounterRouteMeta>>;
  counterDepartureLogs?: Record<string, CounterDepartureLog[]>;
  demoPortalConfig?: DemoPortalConfig;
  subscriptionInquiries?: SubscriptionInquiry[];
}

export function hashPin(pin: string, salt: string): string {
  return crypto.pbkdf2Sync(pin, salt, 1000, 32, 'sha256').toString('hex');
}

export function generateSalt(): string {
  return crypto.randomBytes(16).toString('hex');
}

function safeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

export function verifyPin(pin: string, hash: string, salt: string): boolean {
  if (!pin || !hash || !salt) return false;
  const calculated = hashPin(pin, salt);
  return safeHexEqual(calculated, hash);
}

export function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

export function verifyPassword(password: string, hash: string, salt: string): boolean {
  if (!password || !hash || !salt) return false;
  const calculated = hashPassword(password, salt);
  return safeHexEqual(calculated, hash);
}

export function normalizeUserRole(role?: string, companyId?: string, loginId?: string): UserRole {
  if (role === 'system_developer' || role === 'super_admin') {
    return companyId ? 'manager_1' : 'system_developer';
  }
  if (loginId?.toLowerCase() === 'admin' && !companyId) {
    return 'system_developer';
  }
  if (role === 'company_admin' || role === 'master_admin' || role === 'manager_1') {
    return 'manager_1';
  }
  if (role === 'moderator' || role === 'manager_2' || role === 'md_1') {
    return 'md_1';
  }
  if (role === 'md_2' || role === 'md_3') {
    return role;
  }
  if (role === 'manager_3') {
    return 'manager_3';
  }
  if (role === 'coordinator' || role === 'down_counter_head') {
    return 'coordinator';
  }
  if (
    role === 'advisor' ||
    role === 'booking_point' ||
    role === 'fuel_manager' ||
    role === 'checker' ||
    role === 'supervisor' ||
    role === 'driver'
  ) {
    return role;
  }
  return 'booking_point';
}

export function isManagingDirectorRole(role?: string): boolean {
  return (
    role === 'md_1' ||
    role === 'md_2' ||
    role === 'md_3' ||
    role === 'manager_2' ||
    role === 'moderator'
  );
}

export function isCompanyManagerRole(role?: string): boolean {
  return (
    role === 'manager_1' ||
    role === 'master_admin' ||
    role === 'company_admin' ||
    isManagingDirectorRole(role) ||
    role === 'manager_3'
  );
}

export function isSystemDeveloperRole(user?: { role?: string; companyId?: string }): boolean {
  return Boolean(
    user &&
      !user.companyId &&
      (user.role === 'system_developer' || user.role === 'super_admin')
  );
}

export function isDedicatedRoadBookingCounter(
  counter?: Pick<Counter, 'isSystemFixed' | 'name' | 'code'> | null
): boolean {
  if (!counter) return false;
  if (counter.isSystemFixed) return true;
  const trimmedName = String(counter.name || '').trim();
  if (trimmedName.startsWith('রোড বুকিং') || trimmedName.toLowerCase().includes('road booking')) {
    return true;
  }
  const code = String(counter.code || '').trim().toUpperCase();
  return code === 'ROADUP' || code === 'ROADDN';
}

export function sanitizeSlugInput(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export function generateUniqueCompanySlug(
  name: string,
  companies: StoredCompany[],
  excludeId?: string,
  preferredSlug?: string
): string {
  const used = new Set(
    companies
      .filter((c) => c.id !== excludeId && c.slug)
      .map((c) => c.slug!.toLowerCase())
  );
  let base = sanitizeSlugInput(preferredSlug || name);
  if (!base || base.length < 2) {
    const firstWord = (name || '').trim().split(/\s+/)[0] || '';
    base = sanitizeSlugInput(firstWord) || 'company';
  }
  if (!used.has(base)) return base;
  let idx = 2;
  while (used.has(`${base}-${idx}`)) {
    idx++;
  }
  return `${base}-${idx}`;
}

export function generateUniqueCompanyCode(
  name: string,
  companies: StoredCompany[],
  excludeId?: string,
  preferredCode?: string
): string {
  const used = new Set(
    companies
      .filter((c) => c.id !== excludeId && c.companyCode)
      .map((c) => c.companyCode!.toUpperCase())
  );
  const cleanedPreferred = (preferredCode || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 16);
  const words = (name || '').trim().toUpperCase().replace(/[^A-Z0-9\s]/g, '').split(/\s+/).filter(Boolean);
  let base = cleanedPreferred || (words[0] ? words[0].slice(0, 8) : '');
  if (!base || base.length < 2) {
    base = `CMP${Math.floor(100 + Math.random() * 900)}`;
  }
  if (!used.has(base)) return base;
  let idx = 2;
  while (used.has(`${base}${idx}`)) {
    idx++;
  }
  return `${base}${idx}`;
}

export function getDefaultCompanyLoginConfig(): CompanyLoginConfig {
  return {
    authMode: 'both',
    requireCompanyCodeOnGlobal: false,
    customHeadline: '',
    customNotice: '',
  };
}

// Seat Generation Utility is shared via ../src/utils/seatPlan.ts

function getTodayDhakaDate(): string {
  // Asia/Dhaka is UTC+6
  const now = new Date();
  const dhakaTime = new Date(now.getTime() + 6 * 3600 * 1000);
  return dhakaTime.toISOString().split('T')[0];
}

const BN_DIGIT_CHARS = '০১২৩৪৫৬৭৮৯';

export function normalizeComparableDate(raw?: string): string | null {
  if (!raw) return null;
  const ascii = String(raw)
    .replace(/[০-৯]/g, (d) => {
      const idx = BN_DIGIT_CHARS.indexOf(d);
      return idx >= 0 ? String(idx) : d;
    })
    .trim();
  if (!ascii) return null;

  const isValidYmd = (y: number, m: number, d: number) =>
    y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31;

  // 1. YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD (including trailing time/space if non-ISO)
  const ymd = ascii.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:\s+.*)?$/);
  if (ymd) {
    const y = Number(ymd[1]);
    const m = Number(ymd[2]);
    const d = Number(ymd[3]);
    if (isValidYmd(y, m, d)) {
      return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // 2. DD-MM-YYYY or DD/MM/YYYY or DD.MM.YYYY
  const dmy = ascii.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:\s+.*)?$/);
  if (dmy) {
    const d = Number(dmy[1]);
    const m = Number(dmy[2]);
    const y = Number(dmy[3]);
    if (isValidYmd(y, m, d)) {
      return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // 3. ISO timestamp -> Asia/Dhaka date
  if (ascii.includes('T')) {
    const parsed = new Date(ascii);
    if (!isNaN(parsed.getTime())) {
      const dhaka = new Date(parsed.getTime() + 6 * 3600 * 1000);
      return dhaka.toISOString().split('T')[0];
    }
  }

  return null;
}

function getInitialDatabase(): DatabaseSchema {
  const adminSalt = generateSalt();

  const users: StoredUser[] = [
    {
      id: 'usr-01',
      loginId: 'admin',
      name: 'সিস্টেম ডেভেলপার (Data&Code)',
      role: 'system_developer',
      phone: '01700-000000',
      status: 'active',
      pinHash: hashPin('1234', adminSalt),
      pinSalt: adminSalt,
      createdAt: '2026-01-01T08:00:00Z',
    },
  ];

  const settings: SystemSettings = {
    companyName: 'Transport Organization Management System',
    subTitle: 'কাউন্টার বুকিং ও ট্রিপ ইনফরমেশন',
    hotline: '01711-000000',
    defaultFare: 550,
    noticeText: 'সকল কাউন্টারকে দ্রুত বুকিং ও প্রিন্ট সেবা নিশ্চিত করতে অনুরোধ করা হচ্ছে।',
    currency: '৳',
    timezone: 'Asia/Dhaka',
    brandAssetVersion: 2026112701,
    brandLogoUpdatedAt: new Date().toISOString(),
  };

  return {
    companies: [],
    deletedCompanyIds: [],
    users,
    supervisors: [],
    drivers: [],
    counters: [],
    vehicles: [],
    routes: [],
    schedules: [],
    bookings: [],
    reconciliations: [],
    auditLogs: [],
    settings,
    demoPortalConfig: getDefaultDemoPortalConfig(),
    subscriptionInquiries: [],
  };
}

export function getDefaultDemoPortalConfig(): DemoPortalConfig {
  return {
    enabled: true,
    demoSlug: 'transport-org',
    externalUrl: 'https://data-cord-bus-counter-1766.ai.studio/?company=transport-org',
    buttonLabel: 'ডেমো কোম্পানি',
    trialDurationMode: '3_days',
    ownerName: 'Data&Code সাপোর্ট টিম',
    ownerPhone: '01711-000000',
    whatsappNumber: '01711-000000',
    subscriptionOfferNote:
      'লাইভ ডেমো চালিয়ে দেখে আপনার নিজস্ব পরিবহন কোম্পানির নামে অ্যাপ, ডোমেইন ও ট্রেনিং সহ চালু করতে যোগাযোগ করুন।',
    customAdminGuideNote: '',
    customEmployeeGuideNote: '',
    updatedAt: new Date().toISOString(),
  };
}

export function getCompanyPrefix(companyName: string, companyId: string): string {
  const cname = (companyName || '').trim().toUpperCase();
  const en = cname.replace(/[^A-Z]/g, '');
  if (en.length >= 2) return en.slice(0, 3);
  const cid = (companyId || '').replace(/[^a-zA-Z0-9]/g, '').slice(-3).toUpperCase();
  return cid || 'BUS';
}


class Database {
  private data: DatabaseSchema;
  private saveTimer: NodeJS.Timeout | null = null;
  private lock: boolean = false;
  private sqlDirty: boolean = false;
  private sqlSaveQueue: Promise<void> = Promise.resolve();
  private sqlSyncLock: Promise<void> | null = null;
  private lastRevisionCheckAt: number = 0;

  constructor() {
    this.ensureDataDir();
    this.data = this.loadData();
  }

  private ensureDataDir() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  }

  private loadData(): DatabaseSchema {
    try {
      if (fs.existsSync(DB_FILE)) {
        const fileContent = fs.readFileSync(DB_FILE, 'utf-8');
        const parsed = JSON.parse(fileContent);
        if (parsed.users) {
          if (!parsed.companies) parsed.companies = [];
          if (!Array.isArray(parsed.deletedCompanyIds)) parsed.deletedCompanyIds = [];
          if (!parsed.supervisors) parsed.supervisors = [];
          if (!parsed.drivers) parsed.drivers = [];
          if (!parsed.counters) parsed.counters = [];
          if (!parsed.vehicles) parsed.vehicles = [];
          if (!parsed.routes) parsed.routes = [];
          if (!parsed.schedules) parsed.schedules = [];
          if (!parsed.bookings) parsed.bookings = [];
          if (!parsed.reconciliations) parsed.reconciliations = [];
          if (!parsed.auditLogs) parsed.auditLogs = [];
          if (!parsed.fuelEntries) parsed.fuelEntries = [];
          if (!parsed.fuelSettings) parsed.fuelSettings = {};
          if (!parsed.companySettings) parsed.companySettings = {};
          if (!parsed.tripChartTemplates) parsed.tripChartTemplates = {};
          if (!parsed.savedTripCharts) parsed.savedTripCharts = {};
          if (!parsed.tripExpenses) parsed.tripExpenses = {};
          if (!parsed.adminNotes) parsed.adminNotes = {};
          if (!parsed.adminTodos) parsed.adminTodos = {};
          if (!parsed.routeTimeSchedules) parsed.routeTimeSchedules = {};
          if (!parsed.teamMessages) parsed.teamMessages = {};
          if (!parsed.counterGeoMeta) parsed.counterGeoMeta = {};
          if (!parsed.counterRouteMeta) parsed.counterRouteMeta = {};
          if (!parsed.counterDepartureLogs) parsed.counterDepartureLogs = {};
          parsed.demoPortalConfig = {
            ...getDefaultDemoPortalConfig(),
            ...(parsed.demoPortalConfig || {}),
          };
          if (!Array.isArray(parsed.subscriptionInquiries)) parsed.subscriptionInquiries = [];

          // Normalize legacy roles (super_admin -> system_developer, company_admin/master_admin -> manager_1, moderator -> manager_2)
          parsed.users.forEach((u: any) => {
            u.role = normalizeUserRole(u.role, u.companyId, u.loginId);
            if (u.role === 'system_developer' && typeof u.name === 'string') {
              if (u.name === 'মাস্টার এডমিন (Data&Code)') {
                u.name = 'সিস্টেম ডেভেলপার (Data&Code)';
              } else if (u.name.includes('(মাস্টার এডমিন)') || u.name.includes('(মাষ্টার এডমিন)')) {
                u.name = u.name.replace(/\(মাস্টার এডমিন\)|\(মাষ্টার এডমিন\)/g, '(সিস্টেম ডেভেলপার)');
              }
            }
          });
          if (!parsed.users.some((u: any) => isSystemDeveloperRole(u) && u.status === 'active')) {
            const devSalt = generateSalt();
            parsed.users.unshift({
              id: 'usr-01',
              loginId: 'admin',
              name: 'সিস্টেম ডেভেলপার (Data&Code)',
              role: 'system_developer',
              phone: '01700-000000',
              status: 'active',
              pinHash: hashPin('1234', devSalt),
              pinSalt: devSalt,
              createdAt: '2026-01-01T08:00:00Z',
            });
          }

          // Ensure every company has a unique portal slug, companyCode, and loginConfig
          parsed.companies.forEach((c: StoredCompany) => {
            if (!c.slug) {
              c.slug = generateUniqueCompanySlug(c.name, parsed.companies, c.id);
            }
            if (!c.companyCode) {
              c.companyCode = generateUniqueCompanyCode(c.name, parsed.companies, c.id);
            }
            c.loginConfig = {
              ...getDefaultCompanyLoginConfig(),
              ...(c.loginConfig || {}),
            };
          });

          const hasCompanies = Array.isArray(parsed.companies) && parsed.companies.length > 0;
          const hasDeletedHistory = Array.isArray(parsed.deletedCompanyIds) && parsed.deletedCompanyIds.length > 0;
          const rawCompanyName =
            !parsed.settings?.companyName ||
            parsed.settings.companyName === 'Vehicles Management System'
              ? 'Transport Organization Management System'
              : parsed.settings.companyName;
          parsed.settings = {
            companyName: !hasCompanies && hasDeletedHistory ? 'Transport Organization Management System' : rawCompanyName,
            subTitle: parsed.settings?.subTitle || 'কাউন্টার বুকিং ও ট্রিপ ইনফরমেশন',
            hotline: !hasCompanies && hasDeletedHistory ? '01711-000000' : parsed.settings?.hotline || '01711-000000',
            defaultFare: parsed.settings?.defaultFare ?? 550,
            noticeText: parsed.settings?.noticeText || '',
            currency: parsed.settings?.currency || '৳',
            timezone: parsed.settings?.timezone || 'Asia/Dhaka',
            brandAssetVersion: parsed.settings?.brandAssetVersion || 2026112701,
            brandLogoUpdatedAt: parsed.settings?.brandLogoUpdatedAt,
          };

          // Clean any orphaned records from deleted companies automatically on load
          const validIds = new Set((parsed.companies || []).map((c: any) => c.id));
          const deletedIds = new Set(parsed.deletedCompanyIds || []);
          const isOrphan = (cmpId?: string) => {
            if (!cmpId) return false;
            return deletedIds.has(cmpId) || !validIds.has(cmpId);
          };
          parsed.users = (parsed.users || []).filter(
            (u: any) => isSystemDeveloperRole(u) || u.loginId?.toLowerCase() === 'admin' || (u.companyId && !isOrphan(u.companyId))
          );
          parsed.supervisors = (parsed.supervisors || []).filter((x: any) => !isOrphan(x.companyId));
          parsed.drivers = (parsed.drivers || []).filter((x: any) => !isOrphan(x.companyId));
          parsed.counters = (parsed.counters || []).filter((x: any) => !isOrphan(x.companyId));
          parsed.vehicles = (parsed.vehicles || []).filter((x: any) => !isOrphan(x.companyId));
          parsed.routes = (parsed.routes || []).filter((x: any) => !isOrphan(x.companyId));
          parsed.schedules = (parsed.schedules || []).filter((x: any) => !isOrphan(x.companyId));
          parsed.bookings = (parsed.bookings || []).filter((x: any) => !isOrphan(x.companyId));
          parsed.reconciliations = (parsed.reconciliations || []).filter((x: any) => !isOrphan(x.companyId));
          parsed.fuelEntries = (parsed.fuelEntries || []).filter((x: any) => !isOrphan(x.companyId));
          if (parsed.companySettings) {
            for (const cmpKey of Object.keys(parsed.companySettings)) {
              if (!validIds.has(cmpKey) || deletedIds.has(cmpKey)) {
                delete parsed.companySettings[cmpKey];
              }
            }
          }
          if (parsed.tripChartTemplates) {
            for (const cmpKey of Object.keys(parsed.tripChartTemplates)) {
              if (!validIds.has(cmpKey) || deletedIds.has(cmpKey)) {
                delete parsed.tripChartTemplates[cmpKey];
              }
            }
          }
          if (parsed.savedTripCharts) {
            for (const cmpKey of Object.keys(parsed.savedTripCharts)) {
              if (!validIds.has(cmpKey) || deletedIds.has(cmpKey)) {
                delete parsed.savedTripCharts[cmpKey];
              }
            }
          }
          if (parsed.tripExpenses) {
            for (const cmpKey of Object.keys(parsed.tripExpenses)) {
              if (!validIds.has(cmpKey) || deletedIds.has(cmpKey)) {
                delete parsed.tripExpenses[cmpKey];
              }
            }
          }
          if (parsed.adminNotes) {
            for (const cmpKey of Object.keys(parsed.adminNotes)) {
              if (cmpKey !== DEV_NOTES_SCOPE && (!validIds.has(cmpKey) || deletedIds.has(cmpKey))) {
                delete parsed.adminNotes[cmpKey];
              }
            }
          }
          if (parsed.adminTodos) {
            for (const cmpKey of Object.keys(parsed.adminTodos)) {
              if (cmpKey !== DEV_NOTES_SCOPE && (!validIds.has(cmpKey) || deletedIds.has(cmpKey))) {
                delete parsed.adminTodos[cmpKey];
              }
            }
          }
          if (parsed.routeTimeSchedules) {
            for (const cmpKey of Object.keys(parsed.routeTimeSchedules)) {
              if (!validIds.has(cmpKey) || deletedIds.has(cmpKey)) {
                delete parsed.routeTimeSchedules[cmpKey];
              }
            }
          }
          if (parsed.teamMessages) {
            for (const cmpKey of Object.keys(parsed.teamMessages)) {
              if (!validIds.has(cmpKey) || deletedIds.has(cmpKey)) {
                delete parsed.teamMessages[cmpKey];
              }
            }
          }
          if (parsed.counterGeoMeta) {
            for (const cmpKey of Object.keys(parsed.counterGeoMeta)) {
              if (!validIds.has(cmpKey) || deletedIds.has(cmpKey)) {
                delete parsed.counterGeoMeta[cmpKey];
              }
            }
          }
          if (parsed.counterRouteMeta) {
            for (const cmpKey of Object.keys(parsed.counterRouteMeta)) {
              if (!validIds.has(cmpKey) || deletedIds.has(cmpKey)) {
                delete parsed.counterRouteMeta[cmpKey];
              }
            }
          }
          if (parsed.counterDepartureLogs) {
            for (const cmpKey of Object.keys(parsed.counterDepartureLogs)) {
              if (!validIds.has(cmpKey) || deletedIds.has(cmpKey)) {
                delete parsed.counterDepartureLogs[cmpKey];
              }
            }
          }

          const removedFixedRoad = this.removeFixedRoadCountersInData(parsed);
          this.hydrateCounterGeoInData(parsed);
          const backfilledRouteMeta = this.hydrateCounterRouteMetaInData(parsed);
          if (removedFixedRoad || backfilledRouteMeta) {
            this.persistSync(parsed);
          }

          return parsed;
        }
      }
    } catch (err) {
      console.error('Failed to load existing db.json, generating defaults:', err);
    }
    const initial = getInitialDatabase();
    this.persistSync(initial);
    return initial;
  }

  private persistSync(dataToSave: DatabaseSchema) {
    try {
      this.ensureDataDir();
      const content = JSON.stringify(dataToSave, null, 2);
      // Keep a safety backup
      if (fs.existsSync(DB_FILE)) {
        try {
          fs.copyFileSync(DB_FILE, `${DB_FILE}.bak`);
        } catch {
          // ignore backup write issue
        }
      }
      const tmpFile = `${DB_FILE}.tmp`;
      fs.writeFileSync(tmpFile, content, 'utf-8');
      fs.renameSync(tmpFile, DB_FILE);
    } catch (err) {
      console.error('Error saving database to file:', err);
    }
  }

  public save() {
    // Immediate synchronous local snapshot + serialized Cloud SQL PostgreSQL persistence
    this.persistSync(this.data);
    if (isSqlConfigured()) {
      this.sqlDirty = true;
      this.sqlSaveQueue = this.sqlSaveQueue
        .catch(() => {})
        .then(async () => {
          if (!this.sqlDirty) return;
          this.sqlDirty = false;
          const rev = await persistFullSnapshotToSql(this.data, false);
          markSqlStateLoaded(rev);
          this.lastRevisionCheckAt = Date.now();
        });
    }
  }

  public async flushToSql(): Promise<void> {
    if (!isSqlConfigured()) return;
    if (this.sqlDirty) {
      this.sqlDirty = false;
      this.sqlSaveQueue = this.sqlSaveQueue
        .catch(() => {})
        .then(async () => {
          const rev = await persistFullSnapshotToSql(this.data, false);
          markSqlStateLoaded(rev);
          this.lastRevisionCheckAt = Date.now();
        });
    }
    await this.sqlSaveQueue;
  }

  public async syncBrandAssetsToSql(): Promise<void> {
    if (!isSqlConfigured()) return;
    const assets = readBrandAssetsAsBase64Map();
    if (Object.keys(assets).length > 0) {
      await saveBrandAssetsToSql(assets);
    }
  }

  public async ensureSqlSynced(forceCheck: boolean = false): Promise<void> {
    if (!isSqlConfigured()) return;
    // Wait for any in-flight SQL write from this container first
    await this.sqlSaveQueue.catch(() => {});

    const now = Date.now();
    const { localRevision, loadedOnce } = getSqlSyncState();
    if (!forceCheck && loadedOnce && now - this.lastRevisionCheckAt < 1500) {
      return;
    }

    if (this.sqlSyncLock) {
      await this.sqlSyncLock;
      return;
    }

    this.sqlSyncLock = (async () => {
      try {
        const remoteRevision = await getRemoteSqlRevision();
        this.lastRevisionCheckAt = Date.now();

        if (!remoteRevision) {
          // Brand new Cloud SQL database: seed with current initial/local data once
          const rev = await persistFullSnapshotToSql(this.data, true);
          markSqlStateLoaded(rev);
          const customAssets = readBrandAssetsAsBase64Map();
          if (Object.keys(customAssets).length > 0) {
            await saveBrandAssetsToSql(customAssets);
          }
          return;
        }

        if (!loadedOnce || remoteRevision !== localRevision) {
          const loaded = await loadFullSnapshotFromSql();
          const hydrated = this.normalizeLoadedSchema(loaded.snapshot);
          this.data = hydrated;
          this.persistSync(hydrated);
          if (loaded.brandAssets && Object.keys(loaded.brandAssets).length > 0) {
            restoreBrandAssetsFromBase64Map(loaded.brandAssets);
          }
        }
      } finally {
        this.sqlSyncLock = null;
      }
    })();

    await this.sqlSyncLock;
  }

  private normalizeLoadedSchema(parsed: any): DatabaseSchema {
    if (!parsed.companies) parsed.companies = [];
    if (!Array.isArray(parsed.deletedCompanyIds)) parsed.deletedCompanyIds = [];
    if (!parsed.supervisors) parsed.supervisors = [];
    if (!parsed.drivers) parsed.drivers = [];
    if (!parsed.counters) parsed.counters = [];
    if (!parsed.vehicles) parsed.vehicles = [];
    if (!parsed.routes) parsed.routes = [];
    if (!parsed.schedules) parsed.schedules = [];
    if (!parsed.bookings) parsed.bookings = [];
    if (!parsed.reconciliations) parsed.reconciliations = [];
    if (!parsed.auditLogs) parsed.auditLogs = [];
    if (!parsed.fuelEntries) parsed.fuelEntries = [];
    if (!parsed.fuelSettings) parsed.fuelSettings = {};
    if (!parsed.companySettings) parsed.companySettings = {};
    if (!parsed.tripChartTemplates) parsed.tripChartTemplates = {};
    if (!parsed.savedTripCharts) parsed.savedTripCharts = {};
    if (!parsed.tripExpenses) parsed.tripExpenses = {};
    if (!parsed.adminNotes) parsed.adminNotes = {};
    if (!parsed.adminTodos) parsed.adminTodos = {};
    if (!parsed.routeTimeSchedules) parsed.routeTimeSchedules = {};
    if (!parsed.teamMessages) parsed.teamMessages = {};
    if (!parsed.counterGeoMeta) parsed.counterGeoMeta = {};
    if (!parsed.counterRouteMeta) parsed.counterRouteMeta = {};
    if (!parsed.counterDepartureLogs) parsed.counterDepartureLogs = {};
    parsed.demoPortalConfig = {
      ...getDefaultDemoPortalConfig(),
      ...(parsed.demoPortalConfig || {}),
    };
    if (!Array.isArray(parsed.subscriptionInquiries)) parsed.subscriptionInquiries = [];

    parsed.users = (parsed.users || []).map((u: any) => ({
      ...u,
      role: normalizeUserRole(u.role, u.companyId, u.loginId),
    }));

    if (!parsed.users.some((u: any) => isSystemDeveloperRole(u) && u.status === 'active')) {
      const devSalt = generateSalt();
      parsed.users.unshift({
        id: 'usr-01',
        loginId: 'admin',
        name: 'সিস্টেম ডেভেলপার (Data&Code)',
        role: 'system_developer',
        phone: '01700-000000',
        status: 'active',
        pinHash: hashPin('1234', devSalt),
        pinSalt: devSalt,
        createdAt: '2026-01-01T08:00:00Z',
      });
    }

    parsed.companies.forEach((c: StoredCompany) => {
      if (!c.slug) {
        c.slug = generateUniqueCompanySlug(c.name, parsed.companies, c.id);
      }
      if (!c.companyCode) {
        c.companyCode = generateUniqueCompanyCode(c.name, parsed.companies, c.id);
      }
      c.loginConfig = {
        ...getDefaultCompanyLoginConfig(),
        ...(c.loginConfig || {}),
      };
    });

    this.removeFixedRoadCountersInData(parsed);
    this.hydrateCounterGeoInData(parsed);
    this.hydrateCounterRouteMetaInData(parsed);

    return parsed as DatabaseSchema;
  }

  private hydrateCounterGeoInData(targetData: Partial<DatabaseSchema>): void {
    if (!targetData || !Array.isArray(targetData.counters)) return;
    const geoMap = targetData.counterGeoMeta || {};
    for (const c of targetData.counters) {
      if (!c.companyId) continue;
      const meta = geoMap[c.companyId]?.[c.id];
      if (!meta) continue;
      if (typeof meta.lat === 'number' && typeof meta.lng === 'number') {
        c.lat = meta.lat;
        c.lng = meta.lng;
      }
      if (typeof meta.estimatedMinutesFromOrigin === 'number') {
        c.estimatedMinutesFromOrigin = meta.estimatedMinutesFromOrigin;
      }
      if (typeof meta.estimatedDistanceKm === 'number') {
        c.estimatedDistanceKm = meta.estimatedDistanceKm;
      }
    }
  }

  private hydrateCounterRouteMetaInData(targetData: Partial<DatabaseSchema>): boolean {
    if (!targetData || !Array.isArray(targetData.counters)) return false;
    if (!targetData.counterRouteMeta) targetData.counterRouteMeta = {};
    const validRouteIdsByCompany = new Map<string, Set<string>>();
    for (const r of targetData.routes || []) {
      if (!r?.companyId || !r?.id) continue;
      if (!validRouteIdsByCompany.has(r.companyId)) {
        validRouteIdsByCompany.set(r.companyId, new Set<string>());
      }
      validRouteIdsByCompany.get(r.companyId)!.add(r.id);
    }

    let backfilled = false;
    for (const c of targetData.counters) {
      if (!c.companyId || !c.id) continue;
      if (!targetData.counterRouteMeta[c.companyId]) {
        targetData.counterRouteMeta[c.companyId] = {};
      }
      const companyMeta = targetData.counterRouteMeta[c.companyId];
      const validSet = validRouteIdsByCompany.get(c.companyId) || new Set<string>();
      const meta = companyMeta[c.id];

      if (meta) {
        if (Array.isArray(meta.routeIds)) {
          const clean = Array.from(
            new Set(
              meta.routeIds
                .map((rid) => String(rid || '').trim())
                .filter((rid) => Boolean(rid) && (validSet.size === 0 || validSet.has(rid)))
            )
          );
          if (clean.length > 0) {
            c.routeIds = clean;
          } else {
            delete c.routeIds;
          }
        }
        if (typeof meta.serialNumber === 'number' && Number.isFinite(meta.serialNumber)) {
          c.serialNumber = meta.serialNumber;
        }
      } else {
        const cleanExistingRoutes = Array.isArray(c.routeIds)
          ? Array.from(
              new Set(
                c.routeIds
                  .map((rid) => String(rid || '').trim())
                  .filter((rid) => Boolean(rid) && (validSet.size === 0 || validSet.has(rid)))
              )
            )
          : [];
        const hasSerial = typeof c.serialNumber === 'number' && Number.isFinite(c.serialNumber);
        if (cleanExistingRoutes.length > 0 || hasSerial) {
          if (cleanExistingRoutes.length > 0) {
            c.routeIds = cleanExistingRoutes;
          } else {
            delete c.routeIds;
          }
          companyMeta[c.id] = {
            ...(cleanExistingRoutes.length > 0 ? { routeIds: cleanExistingRoutes } : {}),
            ...(hasSerial ? { serialNumber: c.serialNumber } : {}),
            updatedAt: new Date().toISOString(),
          };
          backfilled = true;
        }
      }
    }
    return backfilled;
  }

  private isSystemFixedRoadCounterEntry(c?: Partial<Counter> | null): boolean {
    if (!c) return false;
    if (c.isSystemFixed) return true;
    const id = String(c.id || '');
    if (id.startsWith('cnt-road-up-') || id.startsWith('cnt-road-down-')) return true;
    const name = String(c.name || '').trim();
    const code = String(c.code || '').trim().toUpperCase();
    return (
      c.counterType === 'road_booking' &&
      (code === 'ROADUP' || code === 'ROADDN') &&
      (name === 'রোড বুকিং আপ' || name === 'রোড বুকিং ডাউন')
    );
  }

  private removeFixedRoadCountersInData(targetData: Partial<DatabaseSchema>): boolean {
    if (!targetData) return false;
    if (!Array.isArray(targetData.counters)) targetData.counters = [];

    const removedIds = new Set<string>();
    const keptCounters: Counter[] = [];

    for (const c of targetData.counters) {
      if (this.isSystemFixedRoadCounterEntry(c)) {
        if (c.id) removedIds.add(c.id);
        if (c.companyId && c.id && targetData.counterGeoMeta?.[c.companyId]?.[c.id]) {
          delete targetData.counterGeoMeta[c.companyId][c.id];
        }
        if (c.companyId && c.id && targetData.counterRouteMeta?.[c.companyId]?.[c.id]) {
          delete targetData.counterRouteMeta[c.companyId][c.id];
        }
      } else {
        keptCounters.push(c);
      }
    }

    if (removedIds.size === 0) return false;

    targetData.counters = keptCounters;
    if (Array.isArray(targetData.users)) {
      for (const u of targetData.users) {
        if (u.counterId && removedIds.has(u.counterId)) {
          delete u.counterId;
        }
      }
    }

    return true;
  }

  // Companies
  public getCompanies() {
    if (!this.data.companies) this.data.companies = [];
    return this.data.companies;
  }

  public createCompany(data: {
    name: string;
    slug?: string;
    companyCode?: string;
    logoUrl?: string;
    address: string;
    phone: string;
    subscriptionExpiry: string;
    adminLoginId: string;
    adminEmail?: string;
    pin?: string;
    password?: string;
  }) {
    const allCompanies = this.getCompanies();
    const slug = generateUniqueCompanySlug(data.name, allCompanies, undefined, data.slug);
    const companyCode = generateUniqueCompanyCode(data.name, allCompanies, undefined, data.companyCode);

    const cleanLoginId = data.adminLoginId.trim();
    const cleanEmail = data.adminEmail?.trim().toLowerCase() || undefined;

    if (this.data.users.find((u) => u.loginId.toLowerCase() === cleanLoginId.toLowerCase())) {
      throw new Error('এই এডমিন লগইন আইডি ইতিমধ্যেই ব্যবহৃত হচ্ছে।');
    }
    if (cleanEmail && this.data.users.find((u) => u.email?.toLowerCase() === cleanEmail)) {
      throw new Error('এই ইমেইল ইতিমধ্যেই ব্যবহৃত হচ্ছে।');
    }

    const cleanPin = (data.pin || '').trim();
    const cleanPassword = (data.password || '').trim();
    if (!cleanPin && !cleanPassword) {
      throw new Error('প্রাথমিক পিন অথবা পাসওয়ার্ড প্রদান করুন।');
    }

    const salt = generateSalt();
    const pinHash = cleanPin ? hashPin(cleanPin, salt) : '';
    const newCompany: StoredCompany = {
      id: `cmp-${Date.now()}`,
      name: data.name.trim(),
      slug,
      companyCode,
      logoUrl: data.logoUrl || '',
      address: data.address.trim(),
      phone: data.phone.trim(),
      subscriptionExpiry: data.subscriptionExpiry,
      adminLoginId: cleanLoginId,
      adminCredentialClaimed: false,
      loginConfig: getDefaultCompanyLoginConfig(),
      adminPinHash: pinHash,
      adminPinSalt: salt,
      status: 'active' as const,
      createdAt: new Date().toISOString(),
    };
    allCompanies.push(newCompany);

    const userPinSalt = generateSalt();
    const userPwdSalt = cleanPassword ? generateSalt() : undefined;
    this.data.users.push({
      id: `usr-${Date.now()}`,
      loginId: cleanLoginId,
      email: cleanEmail,
      name: `${data.name.trim()} সিস্টেম এডমিনিস্ট্রেটর`,
      role: 'manager_1',
      companyId: newCompany.id,
      phone: data.phone.trim(),
      status: 'active',
      pinHash: cleanPin ? hashPin(cleanPin, userPinSalt) : '',
      pinSalt: cleanPin ? userPinSalt : '',
      passwordHash: cleanPassword && userPwdSalt ? hashPassword(cleanPassword, userPwdSalt) : undefined,
      passwordSalt: userPwdSalt,
      createdAt: new Date().toISOString(),
    });

    this.save();
    return newCompany;
  }

  public updateCompany(
    id: string,
    data: Partial<Company> & { pin?: string; password?: string; adminEmail?: string }
  ) {
    const allCompanies = this.getCompanies();
    const comp = allCompanies.find((c) => c.id === id);
    if (!comp) throw new Error('কোম্পানি খুঁজে পাওয়া যায়নি!');

    if (data.name) comp.name = data.name.trim();
    if (data.slug !== undefined && data.slug.trim()) {
      const candidateSlug = sanitizeSlugInput(data.slug);
      if (candidateSlug.length < 2) {
        throw new Error('পোর্টাল স্লাগ কমপক্ষে ২ অক্ষরের হতে হবে (ইংরেজি অক্ষর ও সংখ্যা)।');
      }
      const dupSlug = allCompanies.find((c) => c.id !== id && c.slug?.toLowerCase() === candidateSlug);
      if (dupSlug) {
        throw new Error(`পোর্টাল স্লাগ "${candidateSlug}" ইতিমধ্যেই অন্য কোম্পানিতে ব্যবহৃত হচ্ছে।`);
      }
      comp.slug = candidateSlug;
    }
    if (data.companyCode !== undefined && data.companyCode.trim()) {
      const candidateCode = data.companyCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      if (candidateCode.length < 2) {
        throw new Error('কোম্পানি কোড কমপক্ষে ২ অক্ষরের হতে হবে।');
      }
      const dupCode = allCompanies.find((c) => c.id !== id && c.companyCode?.toUpperCase() === candidateCode);
      if (dupCode) {
        throw new Error(`কোম্পানি কোড "${candidateCode}" ইতিমধ্যেই ব্যবহৃত হচ্ছে।`);
      }
      comp.companyCode = candidateCode;
    }
    if (data.logoUrl !== undefined) comp.logoUrl = data.logoUrl;
    if (data.address !== undefined) comp.address = data.address.trim();
    if (data.phone !== undefined) comp.phone = data.phone.trim();
    if (data.subscriptionExpiry !== undefined) comp.subscriptionExpiry = data.subscriptionExpiry;
    if (data.status !== undefined) comp.status = data.status;
    if (data.loginConfig !== undefined) {
      comp.loginConfig = {
        ...getDefaultCompanyLoginConfig(),
        ...(comp.loginConfig || {}),
        ...data.loginConfig,
      };
    }

    const adminUser =
      this.data.users.find(
        (u) => u.companyId === id && normalizeUserRole(u.role, u.companyId, u.loginId) === 'manager_1'
      ) || this.data.users.find((u) => u.companyId === id && isCompanyManagerRole(u.role));
    if (data.adminLoginId && data.adminLoginId.trim()) {
      const cleanId = data.adminLoginId.trim();
      const dupUser = this.data.users.find(
        (u) => u.id !== adminUser?.id && u.loginId.toLowerCase() === cleanId.toLowerCase()
      );
      if (dupUser) {
        throw new Error('এই লগইন আইডি ইতিমধ্যেই ব্যবহৃত হচ্ছে।');
      }
      comp.adminLoginId = cleanId;
      if (adminUser) {
        adminUser.loginId = cleanId;
      }
    }
    if (data.adminEmail !== undefined && adminUser) {
      const cleanEmail = data.adminEmail.trim().toLowerCase();
      if (cleanEmail) {
        const dupEmail = this.data.users.find(
          (u) => u.id !== adminUser.id && u.email?.toLowerCase() === cleanEmail
        );
        if (dupEmail) {
          throw new Error('এই ইমেইল ইতিমধ্যেই ব্যবহৃত হচ্ছে।');
        }
        adminUser.email = cleanEmail;
      }
    }
    if (data.pin && data.pin.trim()) {
      const cleanPin = data.pin.trim();
      const salt = generateSalt();
      comp.adminPinSalt = salt;
      comp.adminPinHash = hashPin(cleanPin, salt);

      if (adminUser) {
        const uSalt = generateSalt();
        adminUser.pinSalt = uSalt;
        adminUser.pinHash = hashPin(cleanPin, uSalt);
      }
    }
    if (data.password && data.password.trim() && adminUser) {
      const pSalt = generateSalt();
      adminUser.passwordSalt = pSalt;
      adminUser.passwordHash = hashPassword(data.password.trim(), pSalt);
    }

    this.save();
    return comp;
  }

  public updateCompanyLoginSettings(
    companyId: string,
    payload: {
      slug?: string;
      companyCode?: string;
      loginConfig?: Partial<CompanyLoginConfig>;
    }
  ): StoredCompany {
    return this.updateCompany(companyId, {
      slug: payload.slug,
      companyCode: payload.companyCode,
      loginConfig: payload.loginConfig as CompanyLoginConfig | undefined,
    });
  }

  public getCompanyStats(companyId: string) {
    return {
      users: this.data.users.filter((u) => u.companyId === companyId && !isSystemDeveloperRole(u)).length,
      counters: this.data.counters.filter((c) => c.companyId === companyId).length,
      vehicles: this.data.vehicles.filter((v) => v.companyId === companyId).length,
      routes: this.data.routes.filter((r) => r.companyId === companyId).length,
      supervisors: this.data.supervisors.filter((s) => s.companyId === companyId).length,
      drivers: this.data.drivers.filter((d) => d.companyId === companyId).length,
      schedules: this.data.schedules.filter((s) => s.companyId === companyId).length,
      bookings: this.data.bookings.filter((b) => b.companyId === companyId).length,
      reconciliations: (this.data.reconciliations || []).filter((r) => r.companyId === companyId).length,
      fuelEntries: (this.data.fuelEntries || []).filter((f) => f.companyId === companyId).length,
    };
  }

  public purgeOrphanedCompanyRecords(shouldSave: boolean = true): { removedCount: number } {
    const validIds = new Set(this.getCompanies().map((c) => c.id));
    if (!Array.isArray(this.data.deletedCompanyIds)) this.data.deletedCompanyIds = [];
    const deletedSet = new Set(this.data.deletedCompanyIds);

    let removedCount = 0;
    const filterTenant = <T extends { companyId?: string }>(arr?: T[]): T[] => {
      if (!Array.isArray(arr)) return [];
      const kept = arr.filter((item) => {
        if (!item.companyId) return false;
        if (deletedSet.has(item.companyId)) return false;
        return validIds.has(item.companyId);
      });
      removedCount += arr.length - kept.length;
      return kept;
    };

    const initialUserLen = this.data.users.length;
    this.data.users = this.data.users.filter(
      (u) =>
        isSystemDeveloperRole(u) ||
        (u.loginId.toLowerCase() === 'admin' && !u.companyId) ||
        (!!u.companyId && !deletedSet.has(u.companyId) && validIds.has(u.companyId))
    );
    removedCount += initialUserLen - this.data.users.length;

    this.data.counters = filterTenant(this.data.counters);
    this.data.vehicles = filterTenant(this.data.vehicles);
    this.data.routes = filterTenant(this.data.routes);
    this.data.supervisors = filterTenant(this.data.supervisors);
    this.data.drivers = filterTenant(this.data.drivers);
    this.data.schedules = filterTenant(this.data.schedules);
    this.data.bookings = filterTenant(this.data.bookings);
    this.data.reconciliations = filterTenant(this.data.reconciliations);
    this.data.fuelEntries = filterTenant(this.data.fuelEntries);

    if (this.data.fuelSettings) {
      for (const cmpKey of Object.keys(this.data.fuelSettings)) {
        if (cmpKey !== 'default' && (!validIds.has(cmpKey) || deletedSet.has(cmpKey))) {
          delete this.data.fuelSettings[cmpKey];
          removedCount++;
        }
      }
    }
    if (this.data.companySettings) {
      for (const cmpKey of Object.keys(this.data.companySettings)) {
        if (!validIds.has(cmpKey) || deletedSet.has(cmpKey)) {
          delete this.data.companySettings[cmpKey];
          removedCount++;
        }
      }
    }
    if (this.data.tripChartTemplates) {
      for (const cmpKey of Object.keys(this.data.tripChartTemplates)) {
        if (!validIds.has(cmpKey) || deletedSet.has(cmpKey)) {
          delete this.data.tripChartTemplates[cmpKey];
          removedCount++;
        }
      }
    }
    if (this.data.savedTripCharts) {
      for (const cmpKey of Object.keys(this.data.savedTripCharts)) {
        if (!validIds.has(cmpKey) || deletedSet.has(cmpKey)) {
          delete this.data.savedTripCharts[cmpKey];
          removedCount++;
        }
      }
    }
    if (this.data.tripExpenses) {
      for (const cmpKey of Object.keys(this.data.tripExpenses)) {
        if (!validIds.has(cmpKey) || deletedSet.has(cmpKey)) {
          delete this.data.tripExpenses[cmpKey];
          removedCount++;
        }
      }
    }
    if (this.data.adminNotes) {
      for (const cmpKey of Object.keys(this.data.adminNotes)) {
        if (cmpKey !== DEV_NOTES_SCOPE && (!validIds.has(cmpKey) || deletedSet.has(cmpKey))) {
          delete this.data.adminNotes[cmpKey];
          removedCount++;
        }
      }
    }
    if (this.data.adminTodos) {
      for (const cmpKey of Object.keys(this.data.adminTodos)) {
        if (cmpKey !== DEV_NOTES_SCOPE && (!validIds.has(cmpKey) || deletedSet.has(cmpKey))) {
          delete this.data.adminTodos[cmpKey];
          removedCount++;
        }
      }
    }
    if (this.data.routeTimeSchedules) {
      for (const cmpKey of Object.keys(this.data.routeTimeSchedules)) {
        if (!validIds.has(cmpKey) || deletedSet.has(cmpKey)) {
          delete this.data.routeTimeSchedules[cmpKey];
          removedCount++;
        }
      }
    }
    if (this.data.teamMessages) {
      for (const cmpKey of Object.keys(this.data.teamMessages)) {
        if (!validIds.has(cmpKey) || deletedSet.has(cmpKey)) {
          delete this.data.teamMessages[cmpKey];
          removedCount++;
        }
      }
    }
    if (this.data.counterGeoMeta) {
      for (const cmpKey of Object.keys(this.data.counterGeoMeta)) {
        if (!validIds.has(cmpKey) || deletedSet.has(cmpKey)) {
          delete this.data.counterGeoMeta[cmpKey];
          removedCount++;
        }
      }
    }
    if (this.data.counterRouteMeta) {
      for (const cmpKey of Object.keys(this.data.counterRouteMeta)) {
        if (!validIds.has(cmpKey) || deletedSet.has(cmpKey)) {
          delete this.data.counterRouteMeta[cmpKey];
          removedCount++;
        }
      }
    }
    if (this.data.counterDepartureLogs) {
      for (const cmpKey of Object.keys(this.data.counterDepartureLogs)) {
        if (!validIds.has(cmpKey) || deletedSet.has(cmpKey)) {
          delete this.data.counterDepartureLogs[cmpKey];
          removedCount++;
        }
      }
    }

    const opOrphanRes = this.purgeOrphanedOperationalRecords(false);
    removedCount += opOrphanRes.removedCount;

    if (shouldSave && removedCount > 0) {
      this.save();
    }
    return { removedCount };
  }

  public purgeOrphanedOperationalRecords(shouldSave: boolean = true): {
    removedBookings: number;
    removedReconciliations: number;
    removedCount: number;
  } {
    const validScheduleIds = new Set((this.data.schedules || []).map((s) => s.id));
    let removedBookings = 0;
    let removedReconciliations = 0;

    if (Array.isArray(this.data.bookings)) {
      const before = this.data.bookings.length;
      this.data.bookings = this.data.bookings.filter((b) => validScheduleIds.has(b.scheduleId));
      removedBookings = before - this.data.bookings.length;
    }

    if (Array.isArray(this.data.reconciliations)) {
      const before = this.data.reconciliations.length;
      this.data.reconciliations = this.data.reconciliations.filter((r) => {
        const hasUp = Boolean(r.upTripId);
        const hasDown = Boolean(r.downTripId);
        const upValid = hasUp && validScheduleIds.has(r.upTripId!);
        const downValid = hasDown && validScheduleIds.has(r.downTripId!);
        // Keep only if at least one linked trip exists in schedules (or if reconciliation had no trip IDs at all)
        if (hasUp || hasDown) {
          if (upValid && !downValid && hasDown) {
            r.downTripId = undefined;
            r.downTripNo = undefined;
          }
          if (downValid && !upValid && hasUp) {
            r.upTripId = undefined;
            r.upTripNo = undefined;
          }
          return upValid || downValid;
        }
        return true;
      });
      removedReconciliations = before - this.data.reconciliations.length;
    }

    const removedCount = removedBookings + removedReconciliations;
    if (shouldSave && removedCount > 0) {
      this.save();
    }
    return { removedBookings, removedReconciliations, removedCount };
  }

  public deleteCompany(id: string): { deletedName: string; removedCount: number } {
    const companies = this.getCompanies();
    const index = companies.findIndex((c) => c.id === id);
    if (index === -1) throw new Error('কোম্পানি খুঁজে পাওয়া যায়নি!');
    const deletedName = companies[index].name;
    companies.splice(index, 1);

    if (!Array.isArray(this.data.deletedCompanyIds)) {
      this.data.deletedCompanyIds = [];
    }
    if (!this.data.deletedCompanyIds.includes(id)) {
      this.data.deletedCompanyIds.push(id);
    }

    let removedCount = 1;
    const stripByCompany = <T extends { companyId?: string }>(arr?: T[]): T[] => {
      if (!Array.isArray(arr)) return [];
      const kept = arr.filter((item) => item.companyId !== id);
      removedCount += arr.length - kept.length;
      return kept;
    };

    // Cascade clean ONLY records belonging to this companyId (never affecting any other company)
    const prevUsersLen = this.data.users.length;
    this.data.users = this.data.users.filter(
      (u) => isSystemDeveloperRole(u) || (u.loginId.toLowerCase() === 'admin' && !u.companyId) || u.companyId !== id
    );
    removedCount += prevUsersLen - this.data.users.length;

    this.data.counters = stripByCompany(this.data.counters);
    this.data.vehicles = stripByCompany(this.data.vehicles);
    this.data.routes = stripByCompany(this.data.routes);
    this.data.supervisors = stripByCompany(this.data.supervisors);
    this.data.drivers = stripByCompany(this.data.drivers);
    this.data.schedules = stripByCompany(this.data.schedules);
    this.data.bookings = stripByCompany(this.data.bookings);
    this.data.reconciliations = stripByCompany(this.data.reconciliations);
    this.data.fuelEntries = stripByCompany(this.data.fuelEntries);
    if (this.data.fuelSettings && this.data.fuelSettings[id]) {
      delete this.data.fuelSettings[id];
      removedCount++;
    }
    if (this.data.companySettings && this.data.companySettings[id]) {
      delete this.data.companySettings[id];
      removedCount++;
    }
    if (this.data.tripChartTemplates && this.data.tripChartTemplates[id]) {
      delete this.data.tripChartTemplates[id];
      removedCount++;
    }
    if (this.data.savedTripCharts && this.data.savedTripCharts[id]) {
      delete this.data.savedTripCharts[id];
      removedCount++;
    }
    if (this.data.tripExpenses && this.data.tripExpenses[id]) {
      delete this.data.tripExpenses[id];
      removedCount++;
    }
    if (this.data.adminNotes && this.data.adminNotes[id]) {
      delete this.data.adminNotes[id];
      removedCount++;
    }
    if (this.data.adminTodos && this.data.adminTodos[id]) {
      delete this.data.adminTodos[id];
      removedCount++;
    }
    if (this.data.routeTimeSchedules && this.data.routeTimeSchedules[id]) {
      delete this.data.routeTimeSchedules[id];
      removedCount++;
    }
    if (this.data.teamMessages && this.data.teamMessages[id]) {
      delete this.data.teamMessages[id];
      removedCount++;
    }
    if (this.data.counterGeoMeta && this.data.counterGeoMeta[id]) {
      delete this.data.counterGeoMeta[id];
      removedCount++;
    }
    if (this.data.counterRouteMeta && this.data.counterRouteMeta[id]) {
      delete this.data.counterRouteMeta[id];
      removedCount++;
    }
    if (this.data.counterDepartureLogs && this.data.counterDepartureLogs[id]) {
      delete this.data.counterDepartureLogs[id];
      removedCount++;
    }
    try {
      const uploadDir = path.join(DATA_DIR, 'chat-uploads', path.basename(id));
      if (fs.existsSync(uploadDir)) {
        fs.rmSync(uploadDir, { recursive: true, force: true });
      }
    } catch {}

    if (
      this.data.companies.length === 0 ||
      this.data.settings?.companyName?.trim().toLowerCase() === deletedName.trim().toLowerCase()
    ) {
      this.data.settings = {
        ...this.data.settings,
        companyName: 'Transport Organization Management System',
        subTitle: 'কাউন্টার বুকিং ও ট্রিপ ইনফরমেশন',
        hotline: '01711-000000',
      };
    }

    const orphanRes = this.purgeOrphanedCompanyRecords(false);
    removedCount += orphanRes.removedCount;
    this.save();
    return { deletedName, removedCount };
  }

  // Routes Edit & Delete
  public updateRoute(id: string, data: Partial<RouteItem>) {
    const route = this.data.routes.find((r) => r.id === id);
    if (!route) throw new Error('রুট খুঁজে পাওয়া যায়নি!');
    if (data.routeNumber !== undefined) {
      const parsedNum = Number(data.routeNumber);
      route.routeNumber =
        data.routeNumber !== null && String(data.routeNumber).trim() !== '' && !isNaN(parsedNum) && parsedNum > 0
          ? parsedNum
          : undefined;
    }
    if (data.origin) route.origin = data.origin.trim();
    if (data.destination) route.destination = data.destination.trim();
    if (data.name && data.name.trim()) {
      route.name = data.name.trim();
    } else if (data.origin || data.destination) {
      route.name = `${route.origin} - ${route.destination}`;
    }
    if (data.intermediateStops) route.intermediateStops = data.intermediateStops;
    if (data.direction) route.direction = data.direction;
    if (data.baseFare !== undefined) route.baseFare = data.baseFare;
    if (data.distanceKm !== undefined) route.distanceKm = data.distanceKm;
    if (data.status) route.status = data.status;

    // Keep linked schedules in sync with routeNumber, routeName & vehicleRent
    this.data.schedules.forEach((s) => {
      if (s.routeId === id) {
        if (data.routeNumber !== undefined) s.routeNumber = route.routeNumber;
        s.routeName = route.name;
        if (data.baseFare !== undefined) s.vehicleRent = route.baseFare || 0;
      }
    });

    this.save();
    return route;
  }

  public deleteRoute(id: string, companyId?: string) {
    const index = this.data.routes.findIndex(
      (r) => r.id === id && (!companyId || r.companyId === companyId)
    );
    if (index === -1) throw new Error('রুট খুঁজে পাওয়া যায়নি!');
    const removed = this.data.routes[index];
    this.data.routes.splice(index, 1);

    // Strip deleted route ID from counters and counterRouteMeta
    const targetCompanyId = companyId || removed.companyId;
    for (const c of this.data.counters || []) {
      if (targetCompanyId && c.companyId !== targetCompanyId) continue;
      if (Array.isArray(c.routeIds) && c.routeIds.includes(id)) {
        const nextIds = c.routeIds.filter((rid) => rid !== id);
        if (nextIds.length > 0) {
          c.routeIds = nextIds;
        } else {
          delete c.routeIds;
        }
        this.syncCounterRouteMeta(c.companyId || targetCompanyId || '', c.id, false);
      }
    }

    this.save();
  }

  // Schedule Delete
  public deleteSchedule(
    id: string,
    options?: { force?: boolean; companyId?: string }
  ): { deletedSchedule: Schedule; removedBookingsCount: number } {
    const index = this.data.schedules.findIndex(
      (s) => s.id === id && (!options?.companyId || s.companyId === options.companyId)
    );
    if (index === -1) throw new Error('ট্রিপ শিডিউল খুঁজে পাওয়া যায়নি!');

    const target = this.data.schedules[index];
    const force = Boolean(options?.force);
    const activeBookings = this.data.bookings.filter(
      (b) => b.scheduleId === id && b.status === 'booked'
    );
    if (!force && activeBookings.length > 0) {
      throw new Error(
        `এই ট্রিপে ইতিমধ্যে ${activeBookings.length}টি সিট বুকিং রয়েছে! বুকিংসহ মুছতে চাইলে "বুকিংসহ ফোর্স ডিলিট" অপশন চালু করে ডিলিট করুন।`
      );
    }

    this.data.schedules.splice(index, 1);

    let removedBookingsCount = 0;
    const prevBookingsLen = this.data.bookings.length;
    this.data.bookings = this.data.bookings.filter((b) => b.scheduleId !== id);
    removedBookingsCount = prevBookingsLen - this.data.bookings.length;

    // Clean any broken pair/return links on remaining schedules
    for (const s of this.data.schedules) {
      if (s.linkedTripId === id) {
        s.linkedTripId = undefined;
        s.roundTripPairTripNo = undefined;
        if (s.direction === 'UP') {
          s.returnTripCreated = false;
        }
      }
    }

    // Unlink from reconciliations and remove any reconciliation left with no valid schedules
    if (Array.isArray(this.data.reconciliations)) {
      const validIds = new Set(this.data.schedules.map((s) => s.id));
      this.data.reconciliations = this.data.reconciliations.filter((r) => {
        if (r.upTripId === id) {
          r.upTripId = undefined;
          r.upTripNo = undefined;
        }
        if (r.downTripId === id) {
          r.downTripId = undefined;
          r.downTripNo = undefined;
        }
        const hadTripRef = r.upTripId !== undefined || r.downTripId !== undefined;
        if (!hadTripRef) {
          // Was only linked to the deleted schedule(s) -> remove stale reconciliation
          return false;
        }
        const upValid = r.upTripId ? validIds.has(r.upTripId) : false;
        const downValid = r.downTripId ? validIds.has(r.downTripId) : false;
        return upValid || downValid;
      });
    }

    // Unlink deleted schedule reference from trip expenses
    if (target.companyId && this.data.tripExpenses?.[target.companyId]) {
      for (const exp of this.data.tripExpenses[target.companyId]) {
        if (exp.upTripId === id) exp.upTripId = undefined;
        if (exp.downTripId === id) exp.downTripId = undefined;
      }
    }

    // Also remove from saved trip chart drafts if linked
    if (target.companyId && this.data.savedTripCharts?.[target.companyId]) {
      for (const chart of this.data.savedTripCharts[target.companyId]) {
        for (const draft of Object.values(chart.drafts || {})) {
          if (draft && draft.scheduleId === id) {
            delete draft.scheduleId;
          }
        }
      }
    }

    this.save();
    return { deletedSchedule: target, removedBookingsCount };
  }

  // Bulk Date-Cutoff Purge (Deletes all UP & DOWN trips with normalized date <= cutoffDate, strictly preserving trips > cutoffDate)
  public previewOrPurgeTripsUpToDate(
    companyId: string,
    cutoffDateInput: string,
    options?: {
      dryRun?: boolean;
      includeBookings?: boolean;
      includeReconciliations?: boolean;
      includeSavedCharts?: boolean;
      includeTripExpenses?: boolean;
      includeFuelEntries?: boolean;
    }
  ): {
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
  } {
    const cutoffDate = normalizeComparableDate(cutoffDateInput);
    if (!cutoffDate) {
      throw new Error('সঠিক তারিখ (YYYY-MM-DD অথবা DD-MM-YYYY) প্রদান করুন।');
    }

    const dryRun = Boolean(options?.dryRun);
    const includeBookings = options?.includeBookings !== false;
    const includeReconciliations = options?.includeReconciliations !== false;
    const includeSavedCharts = options?.includeSavedCharts !== false;
    const includeTripExpenses = options?.includeTripExpenses !== false;
    const includeFuelEntries = Boolean(options?.includeFuelEntries);

    const companySchedules = this.data.schedules.filter((s) => s.companyId === companyId);
    const deleteScheduleIds = new Set<string>();
    const preservedScheduleIds = new Set<string>();
    let upTripsToDelete = 0;
    let downTripsToDelete = 0;
    let preservedUpCount = 0;
    let preservedDownCount = 0;

    for (const s of companySchedules) {
      const norm = normalizeComparableDate(s.date);
      if (norm && norm <= cutoffDate) {
        deleteScheduleIds.add(s.id);
        if (s.direction === 'UP') upTripsToDelete++;
        else downTripsToDelete++;
      } else {
        preservedScheduleIds.add(s.id);
        if (norm && norm > cutoffDate) {
          if (s.direction === 'UP') preservedUpCount++;
          else preservedDownCount++;
        }
      }
    }

    // Bookings to remove: attached to deleted schedules OR dated <= cutoffDate (unless attached to a preserved schedule)
    const shouldDeleteBooking = (b: Booking) => {
      if (b.companyId !== companyId) return false;
      if (deleteScheduleIds.has(b.scheduleId)) return true;
      if (!includeBookings) return false;
      if (preservedScheduleIds.has(b.scheduleId)) return false;
      const bDate = normalizeComparableDate(b.tripDate);
      if (bDate && bDate <= cutoffDate) return true;
      // Also remove orphan bookings whose scheduleId no longer exists anywhere in schedules
      if (!companySchedules.some((s) => s.id === b.scheduleId) && (!bDate || bDate <= cutoffDate)) {
        return true;
      }
      return false;
    };

    // Reconciliations to remove: never touch a reconciliation linked to any preserved (> cutoffDate) schedule
    const allCompanySchedIds = new Set(companySchedules.map((s) => s.id));
    const shouldDeleteReconciliation = (r: Reconciliation) => {
      if (!includeReconciliations || r.companyId !== companyId) return false;
      if (
        (r.upTripId && preservedScheduleIds.has(r.upTripId)) ||
        (r.downTripId && preservedScheduleIds.has(r.downTripId))
      ) {
        return false;
      }
      const rDate = normalizeComparableDate(r.operationalDate);
      if (rDate && rDate <= cutoffDate) return true;
      const hasUpRef = Boolean(r.upTripId);
      const hasDownRef = Boolean(r.downTripId);
      const upDeletedOrMissing = hasUpRef && (deleteScheduleIds.has(r.upTripId!) || !allCompanySchedIds.has(r.upTripId!));
      const downDeletedOrMissing = hasDownRef && (deleteScheduleIds.has(r.downTripId!) || !allCompanySchedIds.has(r.downTripId!));
      if (hasUpRef || hasDownRef) {
        if ((!hasUpRef || upDeletedOrMissing) && (!hasDownRef || downDeletedOrMissing)) {
          return true;
        }
      }
      if (rDate && rDate > cutoffDate) return false;
      return Boolean(
        (r.upTripId && deleteScheduleIds.has(r.upTripId)) ||
          (r.downTripId && deleteScheduleIds.has(r.downTripId))
      );
    };

    // Saved trip charts <= cutoffDate
    const companyCharts = this.data.savedTripCharts?.[companyId] || [];
    const shouldDeleteChart = (c: SavedTripChart) => {
      if (!includeSavedCharts) return false;
      const cDate = normalizeComparableDate(c.date);
      return Boolean(cDate && cDate <= cutoffDate);
    };

    // Trip expenses <= cutoffDate
    const companyExpenses = this.data.tripExpenses?.[companyId] || [];
    const shouldDeleteExpense = (e: TripExpenseRecord) => {
      if (!includeTripExpenses) return false;
      if (
        (e.upTripId && preservedScheduleIds.has(e.upTripId)) ||
        (e.downTripId && preservedScheduleIds.has(e.downTripId))
      ) {
        return false;
      }
      const eDate = normalizeComparableDate(e.operationalDate);
      if (eDate && eDate > cutoffDate) return false;
      if (eDate && eDate <= cutoffDate) return true;
      return Boolean(
        (e.upTripId && deleteScheduleIds.has(e.upTripId)) ||
          (e.downTripId && deleteScheduleIds.has(e.downTripId))
      );
    };

    // Fuel entries <= cutoffDate (optional, default false)
    const shouldDeleteFuel = (f: FuelEntry) => {
      if (!includeFuelEntries || f.companyId !== companyId) return false;
      const fDate = normalizeComparableDate(f.date);
      return Boolean(fDate && fDate <= cutoffDate);
    };

    const bookingsToDeleteCount = this.data.bookings.filter(shouldDeleteBooking).length;
    const reconciliationsToDeleteCount = (this.data.reconciliations || []).filter(
      shouldDeleteReconciliation
    ).length;
    const chartsToDeleteCount = companyCharts.filter(shouldDeleteChart).length;
    const expensesToDeleteCount = companyExpenses.filter(shouldDeleteExpense).length;
    const fuelToDeleteCount = (this.data.fuelEntries || []).filter(shouldDeleteFuel).length;

    if (!dryRun) {
      if (deleteScheduleIds.size > 0) {
        this.data.schedules = this.data.schedules.filter((s) => !deleteScheduleIds.has(s.id));
        // Clean stale linkedTripId references on preserved trips (e.g. a 04-12 DOWN return linked to a 03-12 night-hold UP)
        for (const s of this.data.schedules) {
          if (s.companyId === companyId && s.linkedTripId && deleteScheduleIds.has(s.linkedTripId)) {
            s.linkedTripId = undefined;
            s.roundTripPairTripNo = undefined;
            if (s.direction === 'UP') {
              s.returnTripCreated = false;
            }
          }
        }
      }

      this.data.bookings = this.data.bookings.filter((b) => !shouldDeleteBooking(b));

      if (includeReconciliations && Array.isArray(this.data.reconciliations)) {
        this.data.reconciliations = this.data.reconciliations.filter(
          (r) => !shouldDeleteReconciliation(r)
        );
      }

      if (includeSavedCharts && this.data.savedTripCharts?.[companyId]) {
        this.data.savedTripCharts[companyId] = this.data.savedTripCharts[companyId].filter(
          (c) => !shouldDeleteChart(c)
        );
      }

      if (includeTripExpenses && this.data.tripExpenses?.[companyId]) {
        this.data.tripExpenses[companyId] = this.data.tripExpenses[companyId].filter(
          (e) => !shouldDeleteExpense(e)
        );
      }

      if (includeFuelEntries && Array.isArray(this.data.fuelEntries)) {
        this.data.fuelEntries = this.data.fuelEntries.filter((f) => !shouldDeleteFuel(f));
      }

      this.save();
    }

    return {
      cutoffDate,
      dryRun,
      preservedAfterCount: preservedUpCount + preservedDownCount,
      preservedUpCount,
      preservedDownCount,
      deleted: {
        schedules: deleteScheduleIds.size,
        upTrips: upTripsToDelete,
        downTrips: downTripsToDelete,
        bookings: bookingsToDeleteCount,
        reconciliations: reconciliationsToDeleteCount,
        savedCharts: chartsToDeleteCount,
        tripExpenses: expensesToDeleteCount,
        fuelEntries: fuelToDeleteCount,
      },
    };
  }

  // Supervisors Directory (NO LOGIN, NAME & OPTIONAL WHATSAPP PHONE)
  public getSupervisors(companyId?: string) {
    if (!this.data.supervisors) this.data.supervisors = [];
    if (!companyId) return this.data.supervisors;
    return this.data.supervisors.filter((s) => s.companyId === companyId);
  }

  private sanitizeStaffPhone(phone?: string): string {
    if (!phone) return '';
    return String(phone)
      .replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
      .trim()
      .slice(0, 25);
  }

  public createSupervisor(data: { name: string; phone?: string; companyId?: string }) {
    const newSupervisor: Supervisor = {
      id: `sup-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      companyId: data.companyId,
      name: data.name.trim(),
      phone: this.sanitizeStaffPhone(data.phone),
      status: 'active',
      createdAt: new Date().toISOString(),
    };
    this.getSupervisors().push(newSupervisor);
    this.save();
    return newSupervisor;
  }

  public createSupervisorsBulk(names: string[], companyId?: string, singlePhone?: string) {
    const existingSet = new Set(
      this.getSupervisors(companyId).map((s) => s.name.trim().toLowerCase())
    );
    const created: Supervisor[] = [];
    let skippedCount = 0;
    const baseTs = Date.now();
    const nowIso = new Date().toISOString();
    const cleanSinglePhone = names.length === 1 ? this.sanitizeStaffPhone(singlePhone) : '';

    for (let i = 0; i < names.length; i++) {
      const cleanName = names[i].trim();
      if (!cleanName) continue;
      const key = cleanName.toLowerCase();
      if (existingSet.has(key)) {
        skippedCount++;
        continue;
      }
      existingSet.add(key);
      const item: Supervisor = {
        id: `sup-${baseTs}-${i}-${Math.floor(Math.random() * 1000)}`,
        companyId,
        name: cleanName,
        phone: cleanSinglePhone,
        status: 'active',
        createdAt: nowIso,
      };
      this.getSupervisors().push(item);
      created.push(item);
    }
    if (created.length > 0) {
      this.save();
    }
    return { created, skippedCount };
  }

  public updateSupervisor(id: string, data: Partial<Supervisor>) {
    const sup = this.getSupervisors().find((s) => s.id === id);
    if (!sup) throw new Error('সুপারভাইজার খুঁজে পাওয়া যায়নি!');
    if (data.name) sup.name = data.name.trim();
    if (data.phone !== undefined) sup.phone = this.sanitizeStaffPhone(data.phone);
    if (data.status) sup.status = data.status;
    this.save();
    return sup;
  }

  public deleteSupervisor(id: string) {
    const index = this.getSupervisors().findIndex((s) => s.id === id);
    if (index === -1) throw new Error('সুপারভাইজার খুঁজে পাওয়া যায়নি!');
    this.getSupervisors().splice(index, 1);
    this.save();
  }

  // Drivers Directory (NO LOGIN, NAME & OPTIONAL WHATSAPP PHONE)
  public getDrivers(companyId?: string) {
    if (!this.data.drivers) this.data.drivers = [];
    if (!companyId) return this.data.drivers;
    return this.data.drivers.filter((d) => d.companyId === companyId);
  }

  public createDriver(data: { name: string; phone?: string; companyId?: string }) {
    const newDriver: Driver = {
      id: `drv-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      companyId: data.companyId,
      name: data.name.trim(),
      phone: this.sanitizeStaffPhone(data.phone),
      status: 'active',
      createdAt: new Date().toISOString(),
    };
    this.getDrivers().push(newDriver);
    this.save();
    return newDriver;
  }

  public createDriversBulk(names: string[], companyId?: string, singlePhone?: string) {
    const existingSet = new Set(
      this.getDrivers(companyId).map((d) => d.name.trim().toLowerCase())
    );
    const created: Driver[] = [];
    let skippedCount = 0;
    const baseTs = Date.now();
    const nowIso = new Date().toISOString();
    const cleanSinglePhone = names.length === 1 ? this.sanitizeStaffPhone(singlePhone) : '';

    for (let i = 0; i < names.length; i++) {
      const cleanName = names[i].trim();
      if (!cleanName) continue;
      const key = cleanName.toLowerCase();
      if (existingSet.has(key)) {
        skippedCount++;
        continue;
      }
      existingSet.add(key);
      const item: Driver = {
        id: `drv-${baseTs}-${i}-${Math.floor(Math.random() * 1000)}`,
        companyId,
        name: cleanName,
        phone: cleanSinglePhone,
        status: 'active',
        createdAt: nowIso,
      };
      this.getDrivers().push(item);
      created.push(item);
    }
    if (created.length > 0) {
      this.save();
    }
    return { created, skippedCount };
  }

  public updateDriver(id: string, data: Partial<Driver>) {
    const drv = this.getDrivers().find((d) => d.id === id);
    if (!drv) throw new Error('ড্রাইভার খুঁজে পাওয়া যায়নি!');
    if (data.name) drv.name = data.name.trim();
    if (data.phone !== undefined) drv.phone = this.sanitizeStaffPhone(data.phone);
    if (data.status) drv.status = data.status;
    this.save();
    return drv;
  }

  public deleteDriver(id: string) {
    const index = this.getDrivers().findIndex((d) => d.id === id);
    if (index === -1) throw new Error('ড্রাইভার খুঁজে পাওয়া যায়নি!');
    this.getDrivers().splice(index, 1);
    this.save();
  }

  // Vehicles Delete
  public deleteVehicle(id: string) {
    const index = this.data.vehicles.findIndex((v) => v.id === id);
    if (index === -1) throw new Error('গাড়ি খুঁজে পাওয়া যায়নি!');
    const vehicle = this.data.vehicles[index];
    // Check if scheduled
    const active = this.data.schedules.filter(
      (s) => s.vehicleId === id && (s.status === 'scheduled' || s.status === 'running')
    );
    if (active.length > 0) {
      throw new Error(`এই গাড়ির বিপরীতে ${active.length}টি সক্রিয় ট্রিপ রয়েছে। আগে ট্রিপ পরিবর্তন বা বাতিল করুন।`);
    }
    this.data.vehicles.splice(index, 1);
    this.save();
    return vehicle;
  }

  // Counters Delete
  public deleteCounter(id: string) {
    const index = this.data.counters.findIndex((c) => c.id === id);
    if (index === -1) throw new Error('কাউন্টার খুঁজে পাওয়া যায়নি!');
    const counter = this.data.counters[index];
    this.data.counters.splice(index, 1);
    if (counter.companyId && this.data.counterGeoMeta?.[counter.companyId]?.[counter.id]) {
      delete this.data.counterGeoMeta[counter.companyId][counter.id];
    }
    if (counter.companyId && this.data.counterRouteMeta?.[counter.companyId]?.[counter.id]) {
      delete this.data.counterRouteMeta[counter.companyId][counter.id];
    }
    this.save();
    return counter;
  }

  // Users Delete
  public deleteUser(id: string) {
    const index = this.data.users.findIndex((u) => u.id === id);
    if (index === -1) throw new Error('ব্যবহারকারী খুঁজে পাওয়া যায়নি!');
    const user = this.data.users[index];
    if (
      isSystemDeveloperRole(user) &&
      this.data.users.filter((u) => isSystemDeveloperRole(u)).length <= 1
    ) {
      throw new Error('সিস্টেমের একমাত্র সিস্টেম ডেভেলপার অ্যাকাউন্ট মুছে ফেলা সম্ভব নয়!');
    }
    this.data.users.splice(index, 1);
    this.save();
    return user;
  }

  public linkFirebaseUid(userId: string, uid: string) {
    const user = this.data.users.find((u) => u.id === userId);
    if (!user || !uid || user.uid === uid) return;
    for (const other of this.data.users) {
      if (other.id !== userId && other.uid === uid) {
        other.uid = undefined;
      }
    }
    user.uid = uid;
    this.save();
  }

  public updateOwnCredentials(
    userId: string,
    params: {
      currentSecret?: string;
      currentPin?: string;
      newLoginId?: string;
      newEmail?: string;
      newPassword?: string;
      newPin?: string;
      disablePin?: boolean;
    }
  ): User {
    const user = this.data.users.find((u) => u.id === userId);
    if (!user) {
      throw new Error('ব্যবহারকারী খুঁজে পাওয়া যায়নি!');
    }

    const canonicalRole = normalizeUserRole(user.role, user.companyId, user.loginId);
    if (isManagingDirectorRole(canonicalRole) || canonicalRole === 'manager_3') {
      throw new Error(
        'ব্যবস্থাপনা পরিচালক ও ম্যানেজার রোল থেকে আইডি, পাসওয়ার্ড বা পিন পরিবর্তন করার অনুমতি নেই। প্রয়োজনে সিস্টেম এডমিনিস্ট্রেটরের সাথে যোগাযোগ করুন।'
      );
    }

    const toAsciiDigits = (val: string) =>
      val.replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
    const currentSecret = (params.currentSecret ?? params.currentPin ?? '').toString().trim();
    const asciiSecret = toAsciiDigits(currentSecret);
    const matchesPassword =
      Boolean(user.passwordHash && user.passwordSalt) &&
      verifyPassword(currentSecret, user.passwordHash!, user.passwordSalt!);
    const matchesPin =
      Boolean(user.pinHash && user.pinSalt) &&
      (verifyPin(currentSecret, user.pinHash, user.pinSalt) ||
        (asciiSecret !== currentSecret && verifyPin(asciiSecret, user.pinHash, user.pinSalt)));

    if (!currentSecret || (!matchesPassword && !matchesPin)) {
      throw new Error('বর্তমান পাসওয়ার্ড বা পিন সঠিক নয়!');
    }

    const cleanLoginId = params.newLoginId !== undefined ? params.newLoginId.trim() : '';
    const cleanEmail = params.newEmail !== undefined ? params.newEmail.trim().toLowerCase() : undefined;
    const cleanNewPassword = params.newPassword !== undefined ? params.newPassword.trim() : '';
    const cleanNewPin = params.newPin !== undefined ? toAsciiDigits(params.newPin.trim()) : '';

    const canManageEmailAndPassword =
      isSystemDeveloperRole(user) || canonicalRole === 'manager_1';

    if (
      !cleanLoginId &&
      cleanEmail === undefined &&
      !cleanNewPassword &&
      !cleanNewPin &&
      !params.disablePin
    ) {
      throw new Error('পরিবর্তনের জন্য নতুন ইমেইল, লগইন আইডি, পাসওয়ার্ড অথবা পিন দিন।');
    }

    if (cleanLoginId && cleanLoginId.toLowerCase() !== user.loginId.toLowerCase()) {
      if (cleanLoginId.length < 3 || /\s/.test(cleanLoginId)) {
        throw new Error('লগইন আইডি কমপক্ষে ৩ অক্ষরের হতে হবে এবং কোনো স্পেস থাকা যাবে না।');
      }
      const duplicate = this.data.users.find(
        (u) => u.id !== userId && u.loginId.toLowerCase() === cleanLoginId.toLowerCase()
      );
      if (duplicate) {
        throw new Error('এই লগইন আইডি ইতিমধ্যেই ব্যবহৃত হচ্ছে। অন্য একটি ইউনিক আইডি দিন।');
      }
      user.loginId = cleanLoginId;
    }

    if (cleanEmail !== undefined) {
      if (!canManageEmailAndPassword && cleanEmail) {
        throw new Error('ইমেইল শুধুমাত্র ডেভেলপার বা ম্যানেজার অ্যাকাউন্টের জন্য প্রযোজ্য।');
      }
      if (cleanEmail === '') {
        user.email = undefined;
      } else {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          throw new Error('সঠিক ইমেইল ঠিকানা লিখুন।');
        }
        const duplicateEmail = this.data.users.find(
          (u) => u.id !== userId && u.email && u.email.toLowerCase() === cleanEmail
        );
        if (duplicateEmail) {
          throw new Error('এই ইমেইল ঠিকানা ইতিমধ্যেই অন্য অ্যাকাউন্টে ব্যবহৃত হচ্ছে।');
        }
        user.email = cleanEmail;
      }
    }

    if (cleanNewPassword) {
      if (cleanNewPassword.length < 4) {
        throw new Error('নতুন পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে।');
      }
      const pwdSalt = generateSalt();
      user.passwordSalt = pwdSalt;
      user.passwordHash = hashPassword(cleanNewPassword, pwdSalt);
    }

    if (params.disablePin) {
      if (!user.passwordHash) {
        throw new Error('পিন বন্ধ করতে হলে আগে একটি পাসওয়ার্ড সেট করুন।');
      }
      user.pinHash = '';
      user.pinSalt = '';
    } else if (cleanNewPin) {
      if (cleanNewPin.length < 4 || cleanNewPin.length > 6 || !/^\d+$/.test(cleanNewPin)) {
        throw new Error('নতুন পিন কোড অবশ্যই ৪ থেকে ৬ ডিজিটের সংখ্যা হতে হবে।');
      }
      const salt = generateSalt();
      user.pinSalt = salt;
      user.pinHash = hashPin(cleanNewPin, salt);
    }

    // Keep company primary Manager credentials strictly confidential from System Developer
    if (user.companyId && isCompanyManagerRole(user.role)) {
      const comp = this.getCompanies().find((c) => c.id === user.companyId);
      if (comp) {
        comp.adminLoginId = '';
        comp.adminCredentialClaimed = true;
      }
    }

    this.save();
    const { pinHash, pinSalt, passwordHash, passwordSalt, ...safeUser } = user;
    return {
      ...safeUser,
      hasPassword: Boolean(passwordHash),
      hasPin: Boolean(pinHash),
    };
  }

  // Getters with Company Scoping
  public getUsers(companyId?: string) {
    if (!companyId) return this.data.users;
    return this.data.users.filter((u) => u.companyId === companyId && !isSystemDeveloperRole(u));
  }

  public getCounters(companyId?: string) {
    if (companyId) {
      this.hydrateCounterGeoInData(this.data);
      return this.data.counters.filter((c) => c.companyId === companyId);
    }
    this.hydrateCounterGeoInData(this.data);
    return this.data.counters;
  }

  public getVehicles(companyId?: string) {
    if (!companyId) return this.data.vehicles;
    return this.data.vehicles.filter((v) => v.companyId === companyId);
  }

  public getRoutes(companyId?: string) {
    if (!companyId) return this.data.routes;
    return this.data.routes.filter((r) => r.companyId === companyId);
  }

  public getSchedules(companyId?: string) {
    if (!companyId) return this.data.schedules;
    return this.data.schedules.filter((s) => s.companyId === companyId);
  }

  public getBookings(companyId?: string) {
    if (!companyId) return this.data.bookings;
    return this.data.bookings.filter((b) => b.companyId === companyId);
  }

  public getReconciliations(companyId?: string) {
    if (!companyId) return this.data.reconciliations;
    return this.data.reconciliations.filter((r) => r.companyId === companyId);
  }

  public getAuditLogs(companyId?: string) {
    if (!companyId) return this.data.auditLogs;
    return this.data.auditLogs.filter((l) => l.companyId === companyId);
  }

  public getSettings(companyId?: string): SystemSettings {
    if (!companyId) return this.data.settings;
    const saved = this.data.companySettings?.[companyId];
    const company = this.getCompanies().find((c) => c.id === companyId);
    if (saved) return saved;
    return {
      ...this.data.settings,
      companyName: company?.name || this.data.settings.companyName,
      hotline: company?.phone || this.data.settings.hotline,
    };
  }

  public updateSettings(newSettings: Partial<SystemSettings>, companyId?: string): SystemSettings {
    if (!companyId) {
      this.data.settings = { ...this.data.settings, ...newSettings };
      this.save();
      return this.data.settings;
    }
    if (!this.data.companySettings) this.data.companySettings = {};
    const current = this.getSettings(companyId);
    this.data.companySettings[companyId] = { ...current, ...newSettings };
    this.save();
    return this.data.companySettings[companyId];
  }

  public getBrandAssetVersion(): number {
    return this.data.settings?.brandAssetVersion || 2026112701;
  }

  public getBrandLogoUpdatedAt(): string | undefined {
    return this.data.settings?.brandLogoUpdatedAt;
  }

  public bumpBrandAssetVersion(version?: number): number {
    const nextVersion = version || Date.now();
    this.data.settings = {
      ...this.data.settings,
      brandAssetVersion: nextVersion,
      brandLogoUpdatedAt: new Date().toISOString(),
    };
    this.save();
    return nextVersion;
  }

  // Audit Log Helper
  public logAudit(log: Omit<AuditLog, 'id' | 'timestamp'>) {
    const entry: AuditLog = {
      ...log,
      id: `aud-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      timestamp: new Date().toISOString(),
    };
    this.data.auditLogs.unshift(entry);
    // Keep last 1000 logs
    if (this.data.auditLogs.length > 1000) {
      this.data.auditLogs = this.data.auditLogs.slice(0, 1000);
    }
    this.save();
    return entry;
  }

  // ATOMIC SEAT BOOKING with Race-Condition Protection & Counter Commission Calculation
  public atomicBookSeats(params: {
    scheduleId: string;
    counterId: string;
    bookedByUserId: string;
    bookedByUserName: string;
    passengerName: string;
    passengerPhone: string;
    boardingPoint: string;
    destination: string;
    seatNumbers: string[];
    grossSeatFare?: number;
    seatFare?: number;
    cargoFare?: number;
    customTotalFare?: number;
    customFarePerSeat?: number;
  }): { booking: Booking; schedule: Schedule } {
    // Ensure thread-safety in Node.js event loop
    const schedule = this.data.schedules.find((s) => s.id === params.scheduleId);
    if (!schedule) {
      throw new Error('ট্রিপ শিডিউল খুঁজে পাওয়া যায়নি!');
    }

    if (schedule.status === 'cancelled') {
      throw new Error('এই ট্রিপটি বাতিল করা হয়েছে!');
    }

    const cargoFare = Math.max(0, Number(params.cargoFare) || 0);
    const seatList = Array.isArray(params.seatNumbers) ? params.seatNumbers : [];

    if (seatList.length === 0 && cargoFare <= 0) {
      throw new Error('কমপক্ষে একটি সিট অথবা মালের ভাড়া প্রদান করুন।');
    }

    // 1. Validate seats against vehicle layout
    if (seatList.length > 0) {
      const validSeats = generateValidSeatList(schedule.seatCapacity, schedule.hasEngineCoverSeats);
      for (const seat of seatList) {
        if (!validSeats.includes(seat)) {
          throw new Error(`অবৈধ সিট নম্বর: ${seat}। এই গাড়িতে এই সিটটি নেই।`);
        }
      }

      // 2. Check collision with existing active bookings for this schedule
      const activeBookings = this.data.bookings.filter(
        (b) => b.scheduleId === params.scheduleId && b.status === 'booked'
      );

      const alreadyBookedSeats = new Set<string>();
      for (const b of activeBookings) {
        for (const s of b.seatNumbers) {
          alreadyBookedSeats.add(s);
        }
      }

      const collidingSeats = seatList.filter((s) => alreadyBookedSeats.has(s));
      if (collidingSeats.length > 0) {
        throw new Error(
          `দুঃখিত! সিট ${collidingSeats.join(', ')} ইতিমধ্যেই অন্য কাউন্টার বা গ্রাহক দ্বারা বুক করা হয়েছে!`
        );
      }
    }

    // 3. Find Counter
    const counter = this.data.counters.find((c) => c.id === params.counterId);
    if (!counter) {
      throw new Error('কাউন্টার সনাক্ত করা যায়নি!');
    }

    // 4. Calculate Gross Passenger Payment, Counter Commission %, & Net Seat Fare (Database)
    let grossSeatFare = 0;
    let farePerSeat = 0;

    if (seatList.length === 0) {
      grossSeatFare = 0;
      farePerSeat = 0;
    } else if (
      params.grossSeatFare !== undefined &&
      params.grossSeatFare !== null &&
      !isNaN(Number(params.grossSeatFare))
    ) {
      grossSeatFare = Math.max(0, Math.round(Number(params.grossSeatFare)));
      farePerSeat = Math.round(grossSeatFare / seatList.length);
    } else if (
      params.seatFare !== undefined &&
      params.seatFare !== null &&
      !isNaN(Number(params.seatFare))
    ) {
      grossSeatFare = Math.max(0, Math.round(Number(params.seatFare)));
      farePerSeat = Math.round(grossSeatFare / seatList.length);
    } else if (
      params.customFarePerSeat !== undefined &&
      params.customFarePerSeat !== null &&
      !isNaN(Number(params.customFarePerSeat))
    ) {
      farePerSeat = Math.max(0, Math.round(Number(params.customFarePerSeat)));
      grossSeatFare = farePerSeat * seatList.length;
    } else if (
      params.customTotalFare !== undefined &&
      params.customTotalFare !== null &&
      !isNaN(Number(params.customTotalFare))
    ) {
      grossSeatFare = Math.max(0, Math.round(Number(params.customTotalFare) - cargoFare));
      farePerSeat = Math.round(grossSeatFare / seatList.length);
    } else {
      const defaultRate =
        counter.passengerFare !== undefined && Number(counter.passengerFare) > 0
          ? Number(counter.passengerFare)
          : 0;
      if (defaultRate <= 0) {
        throw new Error('সিট ভাড়া প্রদান করুন অথবা কাউন্টারে স্থায়ী সিট ভাড়া সেট করুন!');
      }
      farePerSeat = Math.round(defaultRate);
      grossSeatFare = farePerSeat * seatList.length;
    }

    const commissionPercent =
      seatList.length > 0
        ? Math.min(100, Math.max(0, Number(counter.commissionPercent) || 0))
        : 0;
    const commissionAmount =
      seatList.length > 0 && commissionPercent > 0
        ? Math.round((grossSeatFare * commissionPercent) / 100)
        : 0;
    const seatFare = Math.max(0, grossSeatFare - commissionAmount);
    const grossTotalFare = grossSeatFare + cargoFare;
    const totalFare = seatFare + cargoFare;

    // 5. Generate Ticket Number
    const dateNum = schedule.date.replace(/-/g, '');
    const randomHex = crypto.randomBytes(3).toString('hex').toUpperCase();
    const ticketNo = `ZB-${schedule.direction}-${dateNum}-${randomHex}`;

    const newBooking: Booking = {
      id: `bkg-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      companyId: schedule.companyId || counter.companyId,
      ticketNo,
      scheduleId: schedule.id,
      tripNo: schedule.tripNo,
      tripDate: schedule.date,
      tripTime: schedule.departureTime,
      vehicleRegNo: schedule.vehicleRegNo,
      routeName: schedule.routeName,
      direction: schedule.direction,
      counterId: counter.id,
      counterName: counter.name,
      counterCode: counter.code,
      counterColor: counter.seatColor,
      bookedByUserId: params.bookedByUserId,
      bookedByUserName: params.bookedByUserName,
      passengerName: params.passengerName || 'যাত্রী',
      passengerPhone: params.passengerPhone || '',
      boardingPoint: params.boardingPoint || counter.name,
      destination: params.destination || (schedule.direction === 'UP' ? 'ঢাকা' : 'মাদারীপুর'),
      seatNumbers: seatList,
      totalSeats: seatList.length,
      farePerSeat,
      grossSeatFare,
      commissionPercent,
      commissionAmount,
      seatFare,
      cargoFare,
      grossTotalFare,
      totalFare,
      status: 'booked',
      bookedAt: new Date().toISOString(),
      printedCount: 0,
    };

    // 6. Commit booking and update schedule aggregate with NET amount
    this.data.bookings.push(newBooking);
    schedule.totalBookedSeats = (schedule.totalBookedSeats || 0) + seatList.length;
    const prevSeatCollection =
      schedule.totalSeatCollection !== undefined
        ? schedule.totalSeatCollection
        : Math.max(0, (schedule.totalCollection || 0) - (schedule.totalCargoCollection || 0));
    const prevCargoCollection = schedule.totalCargoCollection || 0;
    schedule.totalSeatCollection = prevSeatCollection + seatFare;
    schedule.totalCargoCollection = prevCargoCollection + cargoFare;
    schedule.totalCollection = schedule.totalSeatCollection + schedule.totalCargoCollection;

    const commissionLogNote =
      commissionAmount > 0
        ? ` (যাত্রী: ৳${grossSeatFare}, কমিশন ${commissionPercent}%: -৳${commissionAmount}, নিট: ৳${seatFare})`
        : '';

    this.logAudit({
      userId: params.bookedByUserId,
      userName: params.bookedByUserName,
      role: 'booking_point',
      actionType: 'CREATE_BOOKING',
      entityType: 'BOOKING',
      entityId: newBooking.id,
      tripIdAffected: schedule.id,
      details: `${counter.name} থেকে টিকিট নং ${ticketNo} (${
        seatList.length > 0 ? `সিট: ${seatList.join(', ')}` : 'মালামাল বুকিং'
      }) বুক করা হয়েছে। সিট ভাড়া: ৳${seatFare}${commissionLogNote}, মালের ভাড়া: ৳${cargoFare}, নিট মোট: ৳${totalFare}`,
      newValues: {
        ticketNo,
        seats: seatList,
        grossSeatFare,
        commissionPercent,
        commissionAmount,
        seatFare,
        cargoFare,
        grossTotalFare,
        totalFare,
      },
    });

    this.save();
    return { booking: newBooking, schedule };
  }

  // ATOMIC BOOKING UPDATE (Seats, Passenger Info, Fare, Counter)
  public updateBooking(params: {
    bookingId: string;
    companyId?: string;
    updatedByUserId: string;
    updatedByUserName: string;
    updatedByRole: string;
    updatedByCounterId?: string;
    counterId?: string;
    passengerName: string;
    passengerPhone: string;
    boardingPoint: string;
    destination: string;
    seatNumbers: string[];
    grossSeatFare?: number;
    seatFare?: number;
    cargoFare?: number;
    customTotalFare?: number;
    customFarePerSeat?: number;
  }): { booking: Booking; schedule: Schedule } {
    const booking = this.data.bookings.find((b) => b.id === params.bookingId);
    if (!booking) {
      throw new Error('বুকিং খুঁজে পাওয়া যায়নি!');
    }
    if (params.companyId && booking.companyId && booking.companyId !== params.companyId) {
      throw new Error('অন্য কোম্পানির বুকিং এডিট করার অনুমতি নেই!');
    }
    if (booking.status !== 'booked') {
      throw new Error('বাতিল হওয়া টিকিট এডিট করা যাবে না!');
    }
    const bookingCounter = this.data.counters.find((c) => c.id === booking.counterId);
    const isRoadCounterBooking = Boolean(
      bookingCounter &&
        bookingCounter.counterType === 'road_booking' &&
        (!params.companyId || !bookingCounter.companyId || bookingCounter.companyId === params.companyId)
    );
    const isSystemRoadBooking = Boolean(
      bookingCounter &&
        isDedicatedRoadBookingCounter(bookingCounter) &&
        (!params.companyId || !bookingCounter.companyId || bookingCounter.companyId === params.companyId)
    );
    const actorRole = normalizeUserRole(params.updatedByRole, params.companyId);
    if (actorRole === 'fuel_manager' || actorRole === 'driver') {
      throw new Error('আপনার রোল থেকে বুকিং এডিট করার অনুমতি নেই!');
    }
    if (actorRole === 'booking_point') {
      if (isSystemRoadBooking) {
        throw new Error('কাউন্টার মাস্টার রোড বুকিং এডিট করতে পারবেন না!');
      }
      if (!params.updatedByCounterId || booking.counterId !== params.updatedByCounterId) {
        throw new Error('আপনি শুধুমাত্র আপনার নিজের কাউন্টারের বুকিং এডিট করতে পারবেন!');
      }
    } else if (actorRole === 'supervisor' || actorRole === 'checker' || actorRole === 'advisor') {
      if (!isRoadCounterBooking) {
        throw new Error('আপনার রোল থেকে শুধুমাত্র রোড বুকিং এডিট করা যাবে!');
      }
    }

    const schedule = this.data.schedules.find((s) => s.id === booking.scheduleId);
    if (!schedule) {
      throw new Error('ট্রিপ শিডিউল খুঁজে পাওয়া যায়নি!');
    }
    if (schedule.status === 'cancelled') {
      throw new Error('বাতিলকৃত ট্রিপের বুকিং এডিট করা যাবে না!');
    }

    const cargoFare = Math.max(0, Number(params.cargoFare) || 0);
    const rawSeatList = Array.isArray(params.seatNumbers) ? params.seatNumbers : [];
    const seatList = Array.from(
      new Set(rawSeatList.map((s) => String(s).trim()).filter(Boolean))
    );

    if (seatList.length === 0 && cargoFare <= 0) {
      throw new Error('কমপক্ষে একটি সিট অথবা মালের ভাড়া প্রদান করুন।');
    }

    if (seatList.length > 0) {
      const validSeats = generateValidSeatList(schedule.seatCapacity, schedule.hasEngineCoverSeats);
      for (const seat of seatList) {
        if (!validSeats.includes(seat)) {
          throw new Error(`অবৈধ সিট নম্বর: ${seat}। এই গাড়িতে এই সিটটি নেই।`);
        }
      }

      const otherActiveBookings = this.data.bookings.filter(
        (b) => b.scheduleId === schedule.id && b.status === 'booked' && b.id !== booking.id
      );
      const alreadyBookedSeats = new Set<string>();
      for (const b of otherActiveBookings) {
        for (const s of b.seatNumbers) {
          alreadyBookedSeats.add(s);
        }
      }

      const collidingSeats = seatList.filter((s) => alreadyBookedSeats.has(s));
      if (collidingSeats.length > 0) {
        throw new Error(
          `দুঃখিত! সিট ${collidingSeats.join(', ')} ইতিমধ্যেই অন্য বুকিংয়ে নেওয়া হয়েছে!`
        );
      }
    }

    const effectiveCounterId =
      actorRole === 'booking_point'
        ? booking.counterId
        : params.counterId || booking.counterId;

    const counter = this.data.counters.find((c) => c.id === effectiveCounterId);
    if (!counter) {
      throw new Error('কাউন্টার সনাক্ত করা যায়নি!');
    }
    if (schedule.companyId && counter.companyId && counter.companyId !== schedule.companyId) {
      throw new Error('অন্য কোম্পানির কাউন্টার নির্বাচন করা যাবে না!');
    }
    if (
      (actorRole === 'supervisor' || actorRole === 'checker' || actorRole === 'advisor') &&
      (counter.counterType !== 'road_booking' || counter.status !== 'active')
    ) {
      throw new Error('আপনার রোল থেকে শুধুমাত্র সক্রিয় রোড বুকিং কাউন্টার ব্যবহার করা যাবে!');
    }

    let grossSeatFare = 0;
    let farePerSeat = 0;

    if (seatList.length === 0) {
      grossSeatFare = 0;
      farePerSeat = 0;
    } else if (
      params.grossSeatFare !== undefined &&
      params.grossSeatFare !== null &&
      !isNaN(Number(params.grossSeatFare))
    ) {
      grossSeatFare = Math.max(0, Math.round(Number(params.grossSeatFare)));
      farePerSeat = Math.round(grossSeatFare / seatList.length);
    } else if (
      params.seatFare !== undefined &&
      params.seatFare !== null &&
      !isNaN(Number(params.seatFare))
    ) {
      grossSeatFare = Math.max(0, Math.round(Number(params.seatFare)));
      farePerSeat = Math.round(grossSeatFare / seatList.length);
    } else if (
      params.customFarePerSeat !== undefined &&
      params.customFarePerSeat !== null &&
      !isNaN(Number(params.customFarePerSeat))
    ) {
      farePerSeat = Math.max(0, Math.round(Number(params.customFarePerSeat)));
      grossSeatFare = farePerSeat * seatList.length;
    } else if (
      params.customTotalFare !== undefined &&
      params.customTotalFare !== null &&
      !isNaN(Number(params.customTotalFare))
    ) {
      grossSeatFare = Math.max(0, Math.round(Number(params.customTotalFare) - cargoFare));
      farePerSeat = Math.round(grossSeatFare / seatList.length);
    } else {
      const defaultRate =
        counter.passengerFare !== undefined && Number(counter.passengerFare) > 0
          ? Number(counter.passengerFare)
          : 0;
      if (defaultRate <= 0) {
        throw new Error('সিট ভাড়া প্রদান করুন অথবা কাউন্টারে স্থায়ী সিট ভাড়া সেট করুন!');
      }
      farePerSeat = Math.round(defaultRate);
      grossSeatFare = farePerSeat * seatList.length;
    }

    const commissionPercent =
      seatList.length > 0
        ? Math.min(100, Math.max(0, Number(counter.commissionPercent) || 0))
        : 0;
    const commissionAmount =
      seatList.length > 0 && commissionPercent > 0
        ? Math.round((grossSeatFare * commissionPercent) / 100)
        : 0;
    const seatFare = Math.max(0, grossSeatFare - commissionAmount);
    const grossTotalFare = grossSeatFare + cargoFare;
    const totalFare = seatFare + cargoFare;

    const previousValues = {
      counterId: booking.counterId,
      counterName: booking.counterName,
      passengerName: booking.passengerName,
      passengerPhone: booking.passengerPhone,
      boardingPoint: booking.boardingPoint,
      destination: booking.destination,
      seats: [...booking.seatNumbers],
      grossSeatFare: booking.grossSeatFare,
      seatFare: booking.seatFare,
      cargoFare: booking.cargoFare,
      totalFare: booking.totalFare,
    };

    booking.counterId = counter.id;
    booking.counterName = counter.name;
    booking.counterCode = counter.code;
    booking.counterColor = counter.seatColor;
    booking.passengerName = params.passengerName?.trim() || 'যাত্রী';
    booking.passengerPhone = params.passengerPhone?.trim() || '';
    booking.boardingPoint = params.boardingPoint?.trim() || counter.name;
    booking.destination =
      params.destination?.trim() || (schedule.direction === 'UP' ? 'ঢাকা' : 'মাদারীপুর');
    booking.seatNumbers = seatList;
    booking.totalSeats = seatList.length;
    booking.farePerSeat = farePerSeat;
    booking.grossSeatFare = grossSeatFare;
    booking.commissionPercent = commissionPercent;
    booking.commissionAmount = commissionAmount;
    booking.seatFare = seatFare;
    booking.cargoFare = cargoFare;
    booking.grossTotalFare = grossTotalFare;
    booking.totalFare = totalFare;

    // Recompute schedule totals directly from all active bookings to guarantee zero numerical drift
    const activeForSchedule = this.data.bookings.filter(
      (b) => b.scheduleId === schedule.id && b.status === 'booked'
    );
    schedule.totalBookedSeats = activeForSchedule.reduce(
      (sum, b) => sum + (Array.isArray(b.seatNumbers) ? b.seatNumbers.length : b.totalSeats || 0),
      0
    );
    schedule.totalSeatCollection = activeForSchedule.reduce((sum, b) => {
      const bCargo = Math.max(0, Number(b.cargoFare) || 0);
      const bSeat =
        b.seatFare !== undefined && b.seatFare !== null && !isNaN(Number(b.seatFare))
          ? Math.max(0, Number(b.seatFare))
          : Math.max(0, (Number(b.totalFare) || 0) - bCargo);
      return sum + bSeat;
    }, 0);
    schedule.totalCargoCollection = activeForSchedule.reduce(
      (sum, b) => sum + Math.max(0, Number(b.cargoFare) || 0),
      0
    );
    schedule.totalCollection = schedule.totalSeatCollection + schedule.totalCargoCollection;

    this.logAudit({
      userId: params.updatedByUserId,
      userName: params.updatedByUserName,
      role: params.updatedByRole,
      actionType: 'UPDATE_BOOKING',
      entityType: 'BOOKING',
      entityId: booking.id,
      tripIdAffected: schedule.id,
      details: `টিকিট নং ${booking.ticketNo} (${counter.name}) এডিট করা হয়েছে — সিট: ${
        seatList.length > 0 ? seatList.join(', ') : 'মালামাল'
      }, সিট ভাড়া: ৳${seatFare}, মাল: ৳${cargoFare}, নিট মোট: ৳${totalFare}`,
      previousValues,
      newValues: {
        counterId: booking.counterId,
        counterName: booking.counterName,
        passengerName: booking.passengerName,
        passengerPhone: booking.passengerPhone,
        boardingPoint: booking.boardingPoint,
        destination: booking.destination,
        seats: seatList,
        grossSeatFare,
        seatFare,
        cargoFare,
        totalFare,
      },
    });

    this.save();
    return { booking, schedule };
  }

  // CANCEL BOOKING
  public cancelBooking(bookingId: string, user: { id: string; name: string; role: string }): Booking {
    const booking = this.data.bookings.find((b) => b.id === bookingId);
    if (!booking) {
      throw new Error('বুকিং খুঁজে পাওয়া যায়নি!');
    }
    if (booking.status === 'cancelled') {
      throw new Error('এই বুকিংটি ইতিমধ্যেই বাতিল করা হয়েছে!');
    }

    booking.status = 'cancelled';
    const cargo = Math.max(0, Number(booking.cargoFare) || 0);
    const seat =
      booking.seatFare !== undefined && booking.seatFare !== null && !isNaN(Number(booking.seatFare))
        ? Math.max(0, Number(booking.seatFare))
        : Math.max(0, (booking.totalFare || 0) - cargo);

    const schedule = this.data.schedules.find((s) => s.id === booking.scheduleId);
    if (schedule) {
      schedule.totalBookedSeats = Math.max(0, (schedule.totalBookedSeats || 0) - booking.totalSeats);
      const prevSeatCollection =
        schedule.totalSeatCollection !== undefined
          ? schedule.totalSeatCollection
          : Math.max(0, (schedule.totalCollection || 0) - (schedule.totalCargoCollection || 0));
      const prevCargoCollection = schedule.totalCargoCollection || 0;
      schedule.totalSeatCollection = Math.max(0, prevSeatCollection - seat);
      schedule.totalCargoCollection = Math.max(0, prevCargoCollection - cargo);
      schedule.totalCollection = schedule.totalSeatCollection + schedule.totalCargoCollection;
    }

    this.logAudit({
      userId: user.id,
      userName: user.name,
      role: user.role,
      actionType: 'CANCEL_BOOKING',
      entityType: 'BOOKING',
      entityId: booking.id,
      tripIdAffected: booking.scheduleId,
      details: `টিকিট নং ${booking.ticketNo} (${
        booking.seatNumbers.length > 0 ? `সিট: ${booking.seatNumbers.join(', ')}` : 'মালামাল বুকিং'
      }) বাতিল করা হয়েছে। রিফান্ড পরিমাণ: ৳${booking.totalFare}`,
      previousValues: { status: 'booked', seats: booking.seatNumbers, seatFare: seat, cargoFare: cargo },
      newValues: { status: 'cancelled' },
    });

    this.save();
    return booking;
  }

  // INCREMENT TICKET PRINT COUNT
  public incrementPrintCount(bookingId: string): Booking {
    const booking = this.data.bookings.find((b) => b.id === bookingId);
    if (!booking) {
      throw new Error('বুকিং খুঁজে পাওয়া যায়নি!');
    }
    booking.printedCount = (booking.printedCount || 0) + 1;
    booking.lastPrintedAt = new Date().toISOString();
    this.save();
    return booking;
  }

  // FUEL MANAGEMENT
  public getFuelEntries(companyId?: string): FuelEntry[] {
    if (!this.data.fuelEntries) this.data.fuelEntries = [];
    if (!companyId) return this.data.fuelEntries;
    return this.data.fuelEntries.filter((f) => !f.companyId || f.companyId === companyId);
  }

  public createFuelEntry(entry: Omit<FuelEntry, 'id' | 'createdAt'>): FuelEntry {
    if (!this.data.fuelEntries) this.data.fuelEntries = [];
    const newEntry: FuelEntry = {
      ...entry,
      id: `fuel-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      createdAt: new Date().toISOString(),
    };
    this.data.fuelEntries.unshift(newEntry);
    this.save();
    return newEntry;
  }

  public updateFuelEntry(id: string, updates: Partial<FuelEntry>): FuelEntry | null {
    if (!this.data.fuelEntries) this.data.fuelEntries = [];
    const idx = this.data.fuelEntries.findIndex((f) => f.id === id);
    if (idx === -1) return null;
    this.data.fuelEntries[idx] = { ...this.data.fuelEntries[idx], ...updates };
    this.save();
    return this.data.fuelEntries[idx];
  }

  public deleteFuelEntry(id: string): boolean {
    if (!this.data.fuelEntries) this.data.fuelEntries = [];
    const initialLen = this.data.fuelEntries.length;
    this.data.fuelEntries = this.data.fuelEntries.filter((f) => f.id !== id);
    if (this.data.fuelEntries.length !== initialLen) {
      this.save();
      return true;
    }
    return false;
  }

  public getFuelSettings(companyId?: string): FuelSettings {
    if (!this.data.fuelSettings) this.data.fuelSettings = {};
    const key = companyId || 'default';
    return (
      this.data.fuelSettings[key] || {
        commonMileage: 4,
        fuelPricePerLiter: 135.4,
      }
    );
  }

  public saveFuelSettings(settings: FuelSettings, companyId?: string): FuelSettings {
    if (!this.data.fuelSettings) this.data.fuelSettings = {};
    const key = companyId || 'default';
    this.data.fuelSettings[key] = {
      commonMileage: Number(settings.commonMileage) || 4,
      fuelPricePerLiter: Number(settings.fuelPricePerLiter) || 135.4,
    };
    this.save();
    return this.data.fuelSettings[key];
  }

  public getTripChartTemplate(companyId: string): TripChartTemplate {
    if (!this.data.tripChartTemplates) this.data.tripChartTemplates = {};
    const existing = this.data.tripChartTemplates[companyId];
    if (existing && Array.isArray(existing.sections)) {
      return existing;
    }

    const activeUpRoutes = (this.data.routes || [])
      .filter((r) => r.companyId === companyId && r.status === 'active' && r.direction === 'UP')
      .sort((a, b) => {
        const na = typeof a.routeNumber === 'number' ? a.routeNumber : Number.MAX_SAFE_INTEGER;
        const nb = typeof b.routeNumber === 'number' ? b.routeNumber : Number.MAX_SAFE_INTEGER;
        if (na !== nb) return na - nb;
        return a.name.localeCompare(b.name);
      });

    const starterTimes = ['06:00 AM', '07:00 AM', '08:00 AM', '09:00 AM', '10:00 AM'];
    const sections: TripChartSection[] =
      activeUpRoutes.length > 0
        ? activeUpRoutes.map((route, sIdx) => ({
            id: `sec-${route.id}-${sIdx + 1}`,
            title:
              route.origin && route.destination
                ? `${route.origin} থেকে ${route.destination}`
                : route.name,
            contactPhone: '',
            defaultRouteId: route.id,
            sortOrder: sIdx + 1,
            rows: starterTimes.map((t, rIdx) => ({
              id: `row-${route.id}-${rIdx + 1}`,
              serialNo: rIdx + 1,
              departureTime: t,
              routeId: route.id,
            })),
          }))
        : [
            {
              id: 'sec-default-1',
              title: 'আপ ট্রিপ সময়সূচি',
              contactPhone: '',
              defaultRouteId: '',
              sortOrder: 1,
              rows: starterTimes.map((t, rIdx) => ({
                id: `row-default-${rIdx + 1}`,
                serialNo: rIdx + 1,
                departureTime: t,
                routeId: '',
              })),
            },
          ];

    return {
      companyId,
      updatedAt: new Date().toISOString(),
      sections,
    };
  }

  public saveTripChartTemplate(
    companyId: string,
    sectionsInput: TripChartSection[],
    updatedBy?: string
  ): TripChartTemplate {
    if (!this.data.tripChartTemplates) this.data.tripChartTemplates = {};
    const sanitizedSections: TripChartSection[] = (sectionsInput || []).map((sec, sIdx) => {
      const secId = (sec.id || `sec-${Date.now()}-${sIdx + 1}`).trim();
      const defaultRouteId = (sec.defaultRouteId || '').trim();
      const sanitizedRows: TripChartRow[] = (sec.rows || []).map((row, rIdx) => ({
        id: (row.id || `row-${Date.now()}-${sIdx}-${rIdx + 1}`).trim(),
        serialNo: Number(row.serialNo) > 0 ? Math.floor(Number(row.serialNo)) : rIdx + 1,
        departureTime: (row.departureTime || '06:00 AM').trim(),
        routeId: (row.routeId || defaultRouteId || '').trim(),
      }));
      return {
        id: secId,
        title: (sec.title || `সেকশন ${sIdx + 1}`).trim(),
        contactPhone: (sec.contactPhone || '').trim(),
        defaultRouteId,
        sortOrder: sIdx + 1,
        rows: sanitizedRows,
      };
    });

    const saved: TripChartTemplate = {
      companyId,
      updatedAt: new Date().toISOString(),
      updatedBy: updatedBy || '',
      sections: sanitizedSections,
    };
    this.data.tripChartTemplates[companyId] = saved;
    this.save();
    return saved;
  }

  // SAVED DATE-WISE DIGITAL TRIP CHARTS (Per company, per date)
  public getSavedTripCharts(companyId: string): SavedTripChart[] {
    if (!this.data.savedTripCharts) this.data.savedTripCharts = {};
    const list = this.data.savedTripCharts[companyId] || [];
    return [...list].sort((a, b) => b.date.localeCompare(a.date));
  }

  public getSavedTripChartByDate(companyId: string, date: string): SavedTripChart | null {
    const cleanDate = String(date || '').trim();
    if (!cleanDate) return null;
    const list = this.getSavedTripCharts(companyId);
    return list.find((c) => c.date === cleanDate) || null;
  }

  public upsertSavedTripChart(
    companyId: string,
    payload: {
      date: string;
      title?: string;
      sections: TripChartSection[];
      drafts: Record<string, SavedTripChartDraft>;
      createdCount?: number;
      filledCount?: number;
    },
    updatedBy?: string
  ): SavedTripChart {
    if (!this.data.savedTripCharts) this.data.savedTripCharts = {};
    if (!Array.isArray(this.data.savedTripCharts[companyId])) {
      this.data.savedTripCharts[companyId] = [];
    }

    const cleanDate = String(payload.date || '').trim();
    const list = this.data.savedTripCharts[companyId];
    const existingIdx = list.findIndex((c) => c.date === cleanDate);
    const existing = existingIdx >= 0 ? list[existingIdx] : undefined;

    const sanitizedSections: TripChartSection[] = (payload.sections || []).map((sec, sIdx) => {
      const secId = (sec.id || `sec-${Date.now()}-${sIdx + 1}`).trim();
      const defaultRouteId = (sec.defaultRouteId || '').trim();
      const sanitizedRows: TripChartRow[] = (sec.rows || []).map((row, rIdx) => ({
        id: (row.id || `row-${Date.now()}-${sIdx}-${rIdx + 1}`).trim(),
        serialNo: Number(row.serialNo) > 0 ? Math.floor(Number(row.serialNo)) : rIdx + 1,
        departureTime: (row.departureTime || '06:00 AM').trim(),
        routeId: (row.routeId || defaultRouteId || '').trim(),
      }));
      return {
        id: secId,
        title: (sec.title || `সেকশন ${sIdx + 1}`).trim(),
        contactPhone: (sec.contactPhone || '').trim(),
        defaultRouteId,
        sortOrder: sIdx + 1,
        rows: sanitizedRows,
      };
    });

    const sanitizedDrafts: Record<string, SavedTripChartDraft> = {};
    let computedFilled = 0;
    if (payload.drafts && typeof payload.drafts === 'object') {
      for (const [rowId, rawDraft] of Object.entries(payload.drafts)) {
        if (!rawDraft || typeof rawDraft !== 'object') continue;
        const vehicleId = String(rawDraft.vehicleId || '').trim();
        const driver = String(rawDraft.driver || '').trim();
        const supervisor = String(rawDraft.supervisor || '').trim();
        const scheduleId = rawDraft.scheduleId ? String(rawDraft.scheduleId).trim() : undefined;
        if (!vehicleId && !driver && !supervisor && !scheduleId) continue;
        sanitizedDrafts[rowId] = {
          vehicleId,
          driver,
          supervisor,
          ...(scheduleId ? { scheduleId } : {}),
        };
        if (vehicleId || supervisor) {
          computedFilled++;
        }
      }
    }

    const record: SavedTripChart = {
      id: existing?.id || `schart-${cleanDate}-${Date.now().toString(36)}`,
      companyId,
      date: cleanDate,
      title: String(payload.title || '').trim(),
      sections: sanitizedSections,
      drafts: sanitizedDrafts,
      createdCount:
        payload.createdCount !== undefined
          ? Math.max(0, Number(payload.createdCount) || 0)
          : existing?.createdCount || 0,
      filledCount:
        payload.filledCount !== undefined
          ? Math.max(0, Number(payload.filledCount) || 0)
          : computedFilled,
      updatedAt: new Date().toISOString(),
      updatedBy: updatedBy || existing?.updatedBy || '',
    };

    if (existingIdx >= 0) {
      list[existingIdx] = record;
    } else {
      list.unshift(record);
    }

    this.save();
    return record;
  }

  public deleteSavedTripChart(companyId: string, dateOrId: string): SavedTripChart | null {
    if (!this.data.savedTripCharts || !Array.isArray(this.data.savedTripCharts[companyId])) {
      return null;
    }
    const list = this.data.savedTripCharts[companyId];
    const target = String(dateOrId || '').trim();
    const idx = list.findIndex((c) => c.date === target || c.id === target);
    if (idx === -1) return null;
    const [removed] = list.splice(idx, 1);
    this.save();
    return removed;
  }

  // TRIP EXPENSES (Per company, per operational round-trip)
  public getTripExpenses(companyId?: string, date?: string): TripExpenseRecord[] {
    if (!this.data.tripExpenses) this.data.tripExpenses = {};
    if (!companyId) {
      const all: TripExpenseRecord[] = [];
      for (const list of Object.values(this.data.tripExpenses)) {
        if (Array.isArray(list)) all.push(...list);
      }
      return date ? all.filter((e) => e.operationalDate === date) : all;
    }
    const list = this.data.tripExpenses[companyId] || [];
    return date ? list.filter((e) => e.operationalDate === date) : list;
  }

  public getTripExpenseCategories(companyId: string): TripExpenseCategoryConfig[] {
    const settings = this.getSettings(companyId);
    return normalizeTripExpenseCategories(settings?.tripExpenseCategories);
  }

  public updateTripExpenseCategories(
    companyId: string,
    categories: TripExpenseCategoryConfig[]
  ): TripExpenseCategoryConfig[] {
    const normalized = normalizeTripExpenseCategories(categories);
    this.updateSettings({ tripExpenseCategories: normalized }, companyId);
    return normalized;
  }

  public getWaybillOfficePresets(companyId: string): WaybillOfficePresetItem[] {
    const settings = this.getSettings(companyId);
    return normalizeWaybillOfficePresets(settings?.waybillOfficePresets);
  }

  public updateWaybillOfficePresets(
    companyId: string,
    presets: WaybillOfficePresetItem[]
  ): WaybillOfficePresetItem[] {
    const normalized = normalizeWaybillOfficePresets(presets);
    this.updateSettings({ waybillOfficePresets: normalized }, companyId);
    return normalized;
  }

  public findMatchingTripExpenseRecord(
    companyId: string,
    payload: {
      id?: string;
      operationalDate: string;
      vehicleId?: string;
      vehicleRegNo: string;
      upTripId?: string;
      downTripId?: string;
      reconciliationId?: string;
    }
  ): TripExpenseRecord | undefined {
    const list = this.data.tripExpenses?.[companyId] || [];
    const normalizeReg = (s: string) =>
      String(s || '').replace(/ঢাকা\s*মেট্রো-ব\s*/g, '').replace(/\s+/g, '').trim().toLowerCase();
    const normVehReg = normalizeReg(payload.vehicleRegNo);

    if (payload.id) {
      const byId = list.find((e) => e.id === payload.id);
      if (byId) return byId;
    }
    if (payload.reconciliationId) {
      const byRec = list.find((e) => e.reconciliationId === payload.reconciliationId);
      if (byRec) return byRec;
    }
    if (payload.upTripId || payload.downTripId) {
      const byTrip = list.find(
        (e) =>
          (payload.upTripId && e.upTripId && e.upTripId === payload.upTripId) ||
          (payload.downTripId && e.downTripId && e.downTripId === payload.downTripId)
      );
      if (byTrip) return byTrip;
    }
    return list.find((e) => {
      if (e.operationalDate !== payload.operationalDate) return false;
      const sameVeh =
        (payload.vehicleId && e.vehicleId && e.vehicleId === payload.vehicleId) ||
        (normVehReg && normalizeReg(e.vehicleRegNo) === normVehReg);
      if (!sameVeh) return false;
      if (payload.upTripId && e.upTripId && e.upTripId !== payload.upTripId) return false;
      if (payload.downTripId && e.downTripId && e.downTripId !== payload.downTripId) return false;
      return true;
    });
  }

  public upsertTripExpense(
    companyId: string,
    payload: {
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
      upCustomExpenses?: Array<{ id?: string; title?: string; amount?: number; isLocked?: boolean }>;
      downCustomExpenses?: Array<{ id?: string; title?: string; amount?: number; isLocked?: boolean }>;
      lockedUpKeys?: string[];
      lockedDownKeys?: string[];
      officeCreditItems?: Array<{
        id?: string;
        side?: 'credit' | 'debit';
        title?: string;
        amount?: number;
        isLocked?: boolean;
        presetId?: string;
      }>;
      officeDebitItems?: Array<{
        id?: string;
        side?: 'credit' | 'debit';
        title?: string;
        amount?: number;
        isLocked?: boolean;
        presetId?: string;
      }>;
      waybillSummary?: WaybillSettlementSummary;
      tollExpense?: number;
      driverAllowance?: number;
      supervisorAllowance?: number;
      helperAllowance?: number;
      maintenanceExpense?: number;
      customExpenses?: Array<{ id?: string; title?: string; amount?: number; isLocked?: boolean }>;
      notes?: string;
    },
    updatedBy: string
  ): { record: TripExpenseRecord; previous?: TripExpenseRecord } {
    if (!this.data.tripExpenses) this.data.tripExpenses = {};
    if (!Array.isArray(this.data.tripExpenses[companyId])) {
      this.data.tripExpenses[companyId] = [];
    }

    const list = this.data.tripExpenses[companyId];
    const normalizeReg = (s: string) =>
      String(s || '').replace(/ঢাকা\s*মেট্রো-ব\s*/g, '').replace(/\s+/g, '').trim().toLowerCase();
    const normVehReg = normalizeReg(payload.vehicleRegNo);

    let matchIdx = -1;
    if (payload.id) {
      matchIdx = list.findIndex((e) => e.id === payload.id);
    }
    if (matchIdx === -1 && payload.reconciliationId) {
      matchIdx = list.findIndex((e) => e.reconciliationId === payload.reconciliationId);
    }
    if (matchIdx === -1 && (payload.upTripId || payload.downTripId)) {
      matchIdx = list.findIndex(
        (e) =>
          (payload.upTripId && e.upTripId && e.upTripId === payload.upTripId) ||
          (payload.downTripId && e.downTripId && e.downTripId === payload.downTripId)
      );
    }
    if (matchIdx === -1) {
      matchIdx = list.findIndex((e) => {
        if (e.operationalDate !== payload.operationalDate) return false;
        const sameVeh =
          (payload.vehicleId && e.vehicleId && e.vehicleId === payload.vehicleId) ||
          (normVehReg && normalizeReg(e.vehicleRegNo) === normVehReg);
        if (!sameVeh) return false;
        if (payload.upTripId && e.upTripId && e.upTripId !== payload.upTripId) return false;
        if (payload.downTripId && e.downTripId && e.downTripId !== payload.downTripId) return false;
        return true;
      });
    }

    const cleanMoney = (val: unknown): number => {
      const n = Number(val);
      if (!Number.isFinite(n) || n < 0) return 0;
      return Math.round(n * 100) / 100;
    };

    const cleanSplitMap = (raw?: TripExpenseSplitValues): TripExpenseSplitValues => {
      const out: TripExpenseSplitValues = {};
      if (!raw || typeof raw !== 'object') return out;
      for (const [k, v] of Object.entries(raw)) {
        const key = String(k || '').trim();
        if (!key) continue;
        const amt = cleanMoney(v);
        if (amt > 0) out[key] = amt;
      }
      return out;
    };

    const cleanCustomArray = (
      raw?: Array<{ id?: string; title?: string; amount?: number; isLocked?: boolean }>,
      prefix = 'cexp'
    ): TripCustomExpenseItem[] =>
      Array.isArray(raw)
        ? raw
            .map((item, idx) => ({
              id: String(item?.id || `${prefix}-${Date.now()}-${idx}`),
              title: String(item?.title || '').trim(),
              amount: cleanMoney(item?.amount),
              ...(item?.isLocked ? { isLocked: true } : {}),
            }))
            .filter((item) => item.title.length > 0 || item.amount > 0 || item.isLocked)
        : [];

    const cleanWaybillEntries = (
      raw:
        | Array<{
            id?: string;
            side?: 'credit' | 'debit';
            title?: string;
            amount?: number;
            isLocked?: boolean;
            presetId?: string;
          }>
        | undefined,
      side: 'credit' | 'debit',
      prefix: string
    ): WaybillCustomEntry[] =>
      Array.isArray(raw)
        ? raw
            .map((item, idx) => ({
              id: String(item?.id || `${prefix}-${Date.now()}-${idx}`),
              side,
              title: String(item?.title || '').trim(),
              amount: cleanMoney(item?.amount),
              ...(item?.isLocked ? { isLocked: true } : {}),
              ...(item?.presetId ? { presetId: String(item.presetId).trim() } : {}),
            }))
            .filter((item) => item.title.length > 0 || item.amount > 0 || item.isLocked)
        : [];

    const cleanKeyArray = (raw?: unknown): string[] | undefined => {
      if (!Array.isArray(raw)) return undefined;
      return Array.from(new Set(raw.map((k) => String(k || '').trim()).filter(Boolean)));
    };

    const hasSplitPayload = Boolean(
      payload.upExpenses !== undefined ||
        payload.downExpenses !== undefined ||
        payload.upCustomExpenses !== undefined ||
        payload.downCustomExpenses !== undefined
    );

    const categories = this.getTripExpenseCategories(companyId);
    const catById = new Map(categories.map((c) => [c.id, c]));

    let upExpenses: TripExpenseSplitValues | undefined;
    let downExpenses: TripExpenseSplitValues | undefined;
    let upCustomExpenses: TripCustomExpenseItem[] | undefined;
    let downCustomExpenses: TripCustomExpenseItem[] | undefined;
    let upTotalExpense: number | undefined;
    let downTotalExpense: number | undefined;

    let tollExpense = 0;
    let driverAllowance = 0;
    let supervisorAllowance = 0;
    let helperAllowance = 0;
    let maintenanceExpense = 0;
    let customExpenses: TripCustomExpenseItem[] = [];
    let totalOperationalExpense = 0;

    if (hasSplitPayload) {
      upExpenses = cleanSplitMap(payload.upExpenses);
      downExpenses = cleanSplitMap(payload.downExpenses);
      upCustomExpenses = cleanCustomArray(payload.upCustomExpenses, 'upcexp');
      downCustomExpenses = cleanCustomArray(payload.downCustomExpenses, 'dncexp');

      const sumMap = (m: TripExpenseSplitValues) =>
        Object.values(m).reduce((s, v) => s + v, 0);
      const sumList = (arr: TripCustomExpenseItem[]) =>
        arr.reduce((s, i) => s + i.amount, 0);

      upTotalExpense = Math.round((sumMap(upExpenses) + sumList(upCustomExpenses)) * 100) / 100;
      downTotalExpense = Math.round((sumMap(downExpenses) + sumList(downCustomExpenses)) * 100) / 100;
      totalOperationalExpense = Math.round((upTotalExpense + downTotalExpense) * 100) / 100;

      // Also populate legacy summary fields for seamless compatibility with summary/audit consumers
      const allCatIds = new Set([...Object.keys(upExpenses), ...Object.keys(downExpenses)]);
      const extraNonLegacyCustom: TripCustomExpenseItem[] = [];

      for (const catId of allCatIds) {
        const combinedVal = Math.round(((upExpenses[catId] || 0) + (downExpenses[catId] || 0)) * 100) / 100;
        const cat = catById.get(catId);
        const legKey =
          cat?.legacyKey ||
          (DEFAULT_TRIP_EXPENSE_CATEGORIES.some((d) => d.id === catId)
            ? (catId as 'tollExpense' | 'driverAllowance' | 'supervisorAllowance' | 'helperAllowance' | 'maintenanceExpense')
            : undefined);

        if (legKey === 'tollExpense') tollExpense += combinedVal;
        else if (legKey === 'driverAllowance') driverAllowance += combinedVal;
        else if (legKey === 'supervisorAllowance') supervisorAllowance += combinedVal;
        else if (legKey === 'helperAllowance') helperAllowance += combinedVal;
        else if (legKey === 'maintenanceExpense') maintenanceExpense += combinedVal;
        else if (combinedVal > 0) {
          extraNonLegacyCustom.push({
            id: `cat-${catId}`,
            title: cat?.label || catId,
            amount: combinedVal,
          });
        }
      }

      customExpenses = [
        ...extraNonLegacyCustom,
        ...upCustomExpenses.map((item) => ({ ...item, title: `আপ: ${item.title}` })),
        ...downCustomExpenses.map((item) => ({ ...item, title: `ডাউন: ${item.title}` })),
      ];
    } else {
      customExpenses = cleanCustomArray(payload.customExpenses, 'cexp');
      tollExpense = cleanMoney(payload.tollExpense);
      driverAllowance = cleanMoney(payload.driverAllowance);
      supervisorAllowance = cleanMoney(payload.supervisorAllowance);
      helperAllowance = cleanMoney(payload.helperAllowance);
      maintenanceExpense = cleanMoney(payload.maintenanceExpense);
      totalOperationalExpense =
        Math.round(
          (tollExpense +
            driverAllowance +
            supervisorAllowance +
            helperAllowance +
            maintenanceExpense +
            customExpenses.reduce((sum, i) => sum + i.amount, 0)) *
            100
        ) / 100;
    }

    const previous = matchIdx >= 0 ? { ...list[matchIdx] } : undefined;
    const lockedUpKeys = cleanKeyArray(payload.lockedUpKeys) ?? previous?.lockedUpKeys;
    const lockedDownKeys = cleanKeyArray(payload.lockedDownKeys) ?? previous?.lockedDownKeys;
    const officeCreditItems =
      payload.officeCreditItems !== undefined
        ? cleanWaybillEntries(payload.officeCreditItems, 'credit', 'wbcred')
        : previous?.officeCreditItems;
    const officeDebitItems =
      payload.officeDebitItems !== undefined
        ? cleanWaybillEntries(payload.officeDebitItems, 'debit', 'wbdeb')
        : previous?.officeDebitItems;
    const waybillSummary =
      payload.waybillSummary !== undefined ? payload.waybillSummary : previous?.waybillSummary;

    const record: TripExpenseRecord = {
      id: previous?.id || `texp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      companyId,
      operationalDate: payload.operationalDate,
      vehicleId: payload.vehicleId || previous?.vehicleId,
      vehicleRegNo: payload.vehicleRegNo.trim(),
      supervisor: payload.supervisor !== undefined ? String(payload.supervisor || '').trim() || undefined : previous?.supervisor,
      upTripId: payload.upTripId || previous?.upTripId,
      downTripId: payload.downTripId || previous?.downTripId,
      reconciliationId: payload.reconciliationId || previous?.reconciliationId,
      ...(hasSplitPayload
        ? {
            upExpenses,
            downExpenses,
            upCustomExpenses,
            downCustomExpenses,
            upTotalExpense,
            downTotalExpense,
          }
        : {}),
      ...(lockedUpKeys ? { lockedUpKeys } : {}),
      ...(lockedDownKeys ? { lockedDownKeys } : {}),
      ...(officeCreditItems !== undefined ? { officeCreditItems } : {}),
      ...(officeDebitItems !== undefined ? { officeDebitItems } : {}),
      ...(waybillSummary !== undefined ? { waybillSummary } : {}),
      tollExpense: Math.round(tollExpense * 100) / 100,
      driverAllowance: Math.round(driverAllowance * 100) / 100,
      supervisorAllowance: Math.round(supervisorAllowance * 100) / 100,
      helperAllowance: Math.round(helperAllowance * 100) / 100,
      maintenanceExpense: Math.round(maintenanceExpense * 100) / 100,
      customExpenses,
      totalOperationalExpense,
      notes: payload.notes !== undefined ? String(payload.notes || '').trim() : previous?.notes || '',
      updatedBy,
      updatedAt: new Date().toISOString(),
    };

    if (matchIdx >= 0) {
      list[matchIdx] = record;
    } else {
      list.unshift(record);
    }

    this.save();
    return { record, previous };
  }

  public deleteTripExpense(companyId: string, id: string): TripExpenseRecord {
    if (!this.data.tripExpenses || !Array.isArray(this.data.tripExpenses[companyId])) {
      throw new Error('ট্রিপ খরচ রেকর্ড খুঁজে পাওয়া যায়নি!');
    }
    const list = this.data.tripExpenses[companyId];
    const idx = list.findIndex((e) => e.id === id);
    if (idx === -1) {
      throw new Error('ট্রিপ খরচ রেকর্ড খুঁজে পাওয়া যায়নি!');
    }
    const [removed] = list.splice(idx, 1);
    this.save();
    return removed;
  }

  public getDeletedCompanyIds(): string[] {
    return Array.isArray(this.data.deletedCompanyIds) ? this.data.deletedCompanyIds : [];
  }

  // VAULT SNAPSHOT & REHYDRATION (Zero-Loss Persistence Across Cold Restarts)
  public isSqlBacked(): boolean {
    return isSqlConfigured();
  }

  public isEmptyFreshState(): boolean {
    return (
      (this.data.companies?.length || 0) === 0 &&
      (this.data.deletedCompanyIds?.length || 0) === 0 &&
      (this.data.users?.length || 0) <= 1 &&
      (this.data.vehicles?.length || 0) === 0 &&
      (this.data.counters?.length || 0) === 0 &&
      (this.data.routes?.length || 0) === 0 &&
      (this.data.schedules?.length || 0) === 0 &&
      (this.data.bookings?.length || 0) === 0
    );
  }

  public getVaultSnapshot(): Partial<DatabaseSchema> {
    return {
      companies: this.data.companies || [],
      deletedCompanyIds: this.data.deletedCompanyIds || [],
      users: this.data.users || [],
      supervisors: this.data.supervisors || [],
      drivers: this.data.drivers || [],
      counters: this.data.counters || [],
      vehicles: this.data.vehicles || [],
      routes: this.data.routes || [],
      schedules: this.data.schedules || [],
      bookings: this.data.bookings || [],
      reconciliations: this.data.reconciliations || [],
      fuelEntries: this.data.fuelEntries || [],
      fuelSettings: this.data.fuelSettings || {},
      companySettings: this.data.companySettings || {},
      tripChartTemplates: this.data.tripChartTemplates || {},
      savedTripCharts: this.data.savedTripCharts || {},
      tripExpenses: this.data.tripExpenses || {},
      adminNotes: this.data.adminNotes || {},
      adminTodos: this.data.adminTodos || {},
      routeTimeSchedules: this.data.routeTimeSchedules || {},
      teamMessages: this.data.teamMessages || {},
      counterGeoMeta: this.data.counterGeoMeta || {},
      counterRouteMeta: this.data.counterRouteMeta || {},
      counterDepartureLogs: this.data.counterDepartureLogs || {},
      settings: this.data.settings,
    };
  }

  public getPlatformVaultSnapshot(): Partial<DatabaseSchema> {
    const devUsers = (this.data.users || [])
      .filter((u) => isSystemDeveloperRole(u))
      .map(({ pinHash, pinSalt, passwordHash, passwordSalt, ...u }) => ({
        ...u,
        pinHash: '',
        pinSalt: '',
      }));
    const safeCompanies = (this.data.companies || []).map((c) => ({
      ...c,
      adminLoginId: '',
      adminPinHash: '',
      adminPinSalt: '',
      adminPasswordHash: '',
      adminPasswordSalt: '',
    }));
    return {
      companies: safeCompanies,
      deletedCompanyIds: this.data.deletedCompanyIds || [],
      users: devUsers,
      supervisors: [],
      drivers: [],
      counters: [],
      vehicles: [],
      routes: [],
      schedules: [],
      bookings: [],
      reconciliations: [],
      fuelEntries: [],
      fuelSettings: {},
      companySettings: {},
      adminNotes: this.data.adminNotes?.[DEV_NOTES_SCOPE]
        ? { [DEV_NOTES_SCOPE]: this.data.adminNotes[DEV_NOTES_SCOPE] }
        : {},
      adminTodos: this.data.adminTodos?.[DEV_NOTES_SCOPE]
        ? { [DEV_NOTES_SCOPE]: this.data.adminTodos[DEV_NOTES_SCOPE] }
        : {},
      settings: this.data.settings,
    };
  }

  public getScopedVaultSnapshot(companyId: string): Partial<DatabaseSchema> {
    const company = this.getCompanies().find((c) => c.id === companyId);
    const safeCompanies = company
      ? [
          {
            id: company.id,
            name: company.name,
            slug: company.slug,
            companyCode: company.companyCode,
            logoUrl: company.logoUrl,
            address: company.address,
            phone: company.phone,
            subscriptionExpiry: company.subscriptionExpiry,
            loginConfig: company.loginConfig,
            adminLoginId: '',
            adminPinHash: '',
            adminPinSalt: '',
            status: company.status,
            createdAt: company.createdAt,
          },
        ]
      : [];

    const safeUsers = this.getUsers(companyId).map(({ pinHash, pinSalt, passwordHash, passwordSalt, ...u }) => ({
      ...u,
      pinHash: '',
      pinSalt: '',
    }));

    return {
      companies: safeCompanies,
      deletedCompanyIds: [],
      users: safeUsers,
      supervisors: this.getSupervisors(companyId),
      drivers: this.getDrivers(companyId),
      counters: this.getCounters(companyId),
      vehicles: this.getVehicles(companyId),
      routes: this.getRoutes(companyId),
      schedules: this.getSchedules(companyId),
      bookings: this.getBookings(companyId),
      reconciliations: this.getReconciliations(companyId),
      fuelEntries: this.getFuelEntries(companyId),
      fuelSettings: { [companyId]: this.getFuelSettings(companyId) },
      companySettings: { [companyId]: this.getSettings(companyId) },
      tripChartTemplates: this.data.tripChartTemplates?.[companyId]
        ? { [companyId]: this.data.tripChartTemplates[companyId] }
        : {},
      savedTripCharts: this.data.savedTripCharts?.[companyId]
        ? { [companyId]: this.data.savedTripCharts[companyId] }
        : {},
      tripExpenses: this.data.tripExpenses?.[companyId]
        ? { [companyId]: this.data.tripExpenses[companyId] }
        : {},
      adminNotes: this.data.adminNotes?.[companyId]
        ? { [companyId]: this.data.adminNotes[companyId] }
        : {},
      adminTodos: this.data.adminTodos?.[companyId]
        ? { [companyId]: this.data.adminTodos[companyId] }
        : {},
      routeTimeSchedules: this.data.routeTimeSchedules?.[companyId]
        ? { [companyId]: this.data.routeTimeSchedules[companyId] }
        : {},
      teamMessages: this.data.teamMessages?.[companyId]
        ? { [companyId]: this.data.teamMessages[companyId] }
        : {},
      counterGeoMeta: this.data.counterGeoMeta?.[companyId]
        ? { [companyId]: this.data.counterGeoMeta[companyId] }
        : {},
      counterRouteMeta: this.data.counterRouteMeta?.[companyId]
        ? { [companyId]: this.data.counterRouteMeta[companyId] }
        : {},
      counterDepartureLogs: this.data.counterDepartureLogs?.[companyId]
        ? { [companyId]: this.data.counterDepartureLogs[companyId] }
        : {},
    };
  }

  public rehydrateFromVault(vault: Partial<DatabaseSchema>): { restoredCount: number } {
    if (!vault || typeof vault !== 'object') {
      return { restoredCount: 0 };
    }

    let restoredCount = 0;

    if (!Array.isArray(this.data.deletedCompanyIds)) {
      this.data.deletedCompanyIds = [];
    }
    if (Array.isArray(vault.deletedCompanyIds)) {
      for (const delId of vault.deletedCompanyIds) {
        if (delId && !this.data.deletedCompanyIds.includes(delId)) {
          this.data.deletedCompanyIds.push(delId);
        }
      }
    }
    const deletedSet = new Set(this.data.deletedCompanyIds);

    const mergeCollection = <T extends { id: string; companyId?: string }>(target: T[], source?: T[], isCompanyList = false) => {
      if (!Array.isArray(source)) return;
      const existingIds = new Set(target.map((item) => item.id));
      for (const item of source) {
        if (!item || !item.id || existingIds.has(item.id)) continue;
        if (isCompanyList && deletedSet.has(item.id)) continue;
        if (!isCompanyList && item.companyId && deletedSet.has(item.companyId)) continue;
        target.push(item);
        existingIds.add(item.id);
        restoredCount++;
      }
    };

    if (!this.data.companies) this.data.companies = [];
    mergeCollection(this.data.companies, vault.companies as StoredCompany[], true);
    this.data.companies.forEach((c) => {
      if (!c.slug) c.slug = generateUniqueCompanySlug(c.name, this.data.companies, c.id);
      if (!c.companyCode) c.companyCode = generateUniqueCompanyCode(c.name, this.data.companies, c.id);
      c.loginConfig = { ...getDefaultCompanyLoginConfig(), ...(c.loginConfig || {}) };
    });

    if (Array.isArray(vault.users)) {
      const existingIds = new Set(this.data.users.map((u) => u.id));
      const existingLoginIds = new Set(this.data.users.map((u) => u.loginId.toLowerCase()));
      for (const rawU of vault.users) {
        const u = rawU as StoredUser;
        if (
          u &&
          u.id &&
          u.loginId &&
          u.loginId.toLowerCase() !== 'admin' &&
          (!u.companyId || !deletedSet.has(u.companyId)) &&
          !existingIds.has(u.id) &&
          !existingLoginIds.has(u.loginId.toLowerCase())
        ) {
          this.data.users.push({
            ...u,
            role: normalizeUserRole(u.role, u.companyId, u.loginId),
          });
          existingIds.add(u.id);
          existingLoginIds.add(u.loginId.toLowerCase());
          restoredCount++;
        }
      }
    }

    if (!this.data.supervisors) this.data.supervisors = [];
    mergeCollection(this.data.supervisors, vault.supervisors);

    if (!this.data.drivers) this.data.drivers = [];
    mergeCollection(this.data.drivers, vault.drivers);

    if (!this.data.counters) this.data.counters = [];
    mergeCollection(this.data.counters, vault.counters);

    if (!this.data.vehicles) this.data.vehicles = [];
    mergeCollection(this.data.vehicles, vault.vehicles);

    if (!this.data.routes) this.data.routes = [];
    mergeCollection(this.data.routes, vault.routes);

    if (!this.data.schedules) this.data.schedules = [];
    mergeCollection(this.data.schedules, vault.schedules);

    if (!this.data.bookings) this.data.bookings = [];
    mergeCollection(this.data.bookings, vault.bookings);

    if (!this.data.reconciliations) this.data.reconciliations = [];
    mergeCollection(this.data.reconciliations, vault.reconciliations);

    if (!this.data.fuelEntries) this.data.fuelEntries = [];
    mergeCollection(this.data.fuelEntries, vault.fuelEntries);

    if (vault.fuelSettings && typeof vault.fuelSettings === 'object') {
      if (!this.data.fuelSettings) this.data.fuelSettings = {};
      for (const [cmpId, fsVal] of Object.entries(vault.fuelSettings)) {
        if (!deletedSet.has(cmpId) && !this.data.fuelSettings[cmpId] && fsVal) {
          this.data.fuelSettings[cmpId] = fsVal;
          restoredCount++;
        }
      }
    }

    if (vault.companySettings && typeof vault.companySettings === 'object') {
      if (!this.data.companySettings) this.data.companySettings = {};
      for (const [cmpId, csVal] of Object.entries(vault.companySettings)) {
        if (!deletedSet.has(cmpId) && !this.data.companySettings[cmpId] && csVal) {
          this.data.companySettings[cmpId] = csVal;
          restoredCount++;
        }
      }
    }

    if (vault.tripChartTemplates && typeof vault.tripChartTemplates === 'object') {
      if (!this.data.tripChartTemplates) this.data.tripChartTemplates = {};
      for (const [cmpId, tmpl] of Object.entries(vault.tripChartTemplates)) {
        if (!deletedSet.has(cmpId) && !this.data.tripChartTemplates[cmpId] && tmpl) {
          this.data.tripChartTemplates[cmpId] = tmpl;
          restoredCount++;
        }
      }
    }

    if (vault.savedTripCharts && typeof vault.savedTripCharts === 'object') {
      if (!this.data.savedTripCharts) this.data.savedTripCharts = {};
      for (const [cmpId, chartList] of Object.entries(vault.savedTripCharts)) {
        if (
          !deletedSet.has(cmpId) &&
          Array.isArray(chartList) &&
          (!this.data.savedTripCharts[cmpId] || this.data.savedTripCharts[cmpId].length === 0)
        ) {
          this.data.savedTripCharts[cmpId] = chartList;
          restoredCount += chartList.length;
        }
      }
    }

    if (vault.tripExpenses && typeof vault.tripExpenses === 'object') {
      if (!this.data.tripExpenses) this.data.tripExpenses = {};
      for (const [cmpId, expList] of Object.entries(vault.tripExpenses)) {
        if (!deletedSet.has(cmpId) && Array.isArray(expList) && (!this.data.tripExpenses[cmpId] || this.data.tripExpenses[cmpId].length === 0)) {
          this.data.tripExpenses[cmpId] = expList;
          restoredCount += expList.length;
        }
      }
    }

    if (vault.adminNotes && typeof vault.adminNotes === 'object') {
      if (!this.data.adminNotes) this.data.adminNotes = {};
      for (const [cmpId, noteList] of Object.entries(vault.adminNotes)) {
        if (!deletedSet.has(cmpId) && Array.isArray(noteList) && (!this.data.adminNotes[cmpId] || this.data.adminNotes[cmpId].length === 0)) {
          this.data.adminNotes[cmpId] = noteList;
          restoredCount += noteList.length;
        }
      }
    }

    if (vault.adminTodos && typeof vault.adminTodos === 'object') {
      if (!this.data.adminTodos) this.data.adminTodos = {};
      for (const [cmpId, todoList] of Object.entries(vault.adminTodos)) {
        if (!deletedSet.has(cmpId) && Array.isArray(todoList) && (!this.data.adminTodos[cmpId] || this.data.adminTodos[cmpId].length === 0)) {
          this.data.adminTodos[cmpId] = todoList;
          restoredCount += todoList.length;
        }
      }
    }

    if (vault.routeTimeSchedules && typeof vault.routeTimeSchedules === 'object') {
      if (!this.data.routeTimeSchedules) this.data.routeTimeSchedules = {};
      for (const [cmpId, timeList] of Object.entries(vault.routeTimeSchedules)) {
        if (!deletedSet.has(cmpId) && Array.isArray(timeList) && (!this.data.routeTimeSchedules[cmpId] || this.data.routeTimeSchedules[cmpId].length === 0)) {
          this.data.routeTimeSchedules[cmpId] = timeList;
          restoredCount += timeList.length;
        }
      }
    }

    if (vault.teamMessages && typeof vault.teamMessages === 'object') {
      if (!this.data.teamMessages) this.data.teamMessages = {};
      for (const [cmpId, msgList] of Object.entries(vault.teamMessages)) {
        if (!deletedSet.has(cmpId) && Array.isArray(msgList) && (!this.data.teamMessages[cmpId] || this.data.teamMessages[cmpId].length === 0)) {
          this.data.teamMessages[cmpId] = msgList;
          restoredCount += msgList.length;
        }
      }
    }

    if (vault.counterGeoMeta && typeof vault.counterGeoMeta === 'object') {
      if (!this.data.counterGeoMeta) this.data.counterGeoMeta = {};
      for (const [cmpId, geoMap] of Object.entries(vault.counterGeoMeta)) {
        if (!deletedSet.has(cmpId) && geoMap && typeof geoMap === 'object' && (!this.data.counterGeoMeta[cmpId] || Object.keys(this.data.counterGeoMeta[cmpId]).length === 0)) {
          this.data.counterGeoMeta[cmpId] = geoMap;
          restoredCount += Object.keys(geoMap).length;
        }
      }
    }

    if (vault.counterRouteMeta && typeof vault.counterRouteMeta === 'object') {
      if (!this.data.counterRouteMeta) this.data.counterRouteMeta = {};
      for (const [cmpId, rMap] of Object.entries(vault.counterRouteMeta)) {
        if (!deletedSet.has(cmpId) && rMap && typeof rMap === 'object' && (!this.data.counterRouteMeta[cmpId] || Object.keys(this.data.counterRouteMeta[cmpId]).length === 0)) {
          this.data.counterRouteMeta[cmpId] = rMap;
          restoredCount += Object.keys(rMap).length;
        }
      }
    }

    if (vault.counterDepartureLogs && typeof vault.counterDepartureLogs === 'object') {
      if (!this.data.counterDepartureLogs) this.data.counterDepartureLogs = {};
      for (const [cmpId, logList] of Object.entries(vault.counterDepartureLogs)) {
        if (!deletedSet.has(cmpId) && Array.isArray(logList) && (!this.data.counterDepartureLogs[cmpId] || this.data.counterDepartureLogs[cmpId].length === 0)) {
          this.data.counterDepartureLogs[cmpId] = logList;
          restoredCount += logList.length;
        }
      }
    }

    if (vault.settings && typeof vault.settings === 'object') {
      const companyNamesSet = new Set(
        (this.data.companies || []).map((c) => c.name.trim().toLowerCase())
      );
      const incomingCompanyName = (vault.settings.companyName || '').trim().toLowerCase();
      // Never pollute global platform settings with an individual/deleted company's brand name
      const isGlobalPlatformSettings =
        Boolean(vault.settings.brandAssetVersion) &&
        (!incomingCompanyName ||
          incomingCompanyName === 'vehicles management system' ||
          !companyNamesSet.has(incomingCompanyName));
      if (isGlobalPlatformSettings && this.data.companies.length === 0) {
        this.data.settings = {
          ...this.data.settings,
          brandAssetVersion: vault.settings.brandAssetVersion || this.data.settings.brandAssetVersion,
          brandLogoUpdatedAt: vault.settings.brandLogoUpdatedAt || this.data.settings.brandLogoUpdatedAt,
        };
      }
    }

    this.removeFixedRoadCountersInData(this.data);
    this.hydrateCounterGeoInData(this.data);
    this.hydrateCounterRouteMetaInData(this.data);
    this.purgeOrphanedCompanyRecords(false);
    if (restoredCount > 0) {
      this.save();
    }

    return { restoredCount };
  }

  public restoreFullBackup(vault: Partial<DatabaseSchema>): { restoredCompanies: number; totalRestored: number } {
    if (!vault || typeof vault !== 'object') {
      throw new Error('অবৈধ ব্যাকআপ ফাইল ফরম্যাট।');
    }

    if (Array.isArray(vault.companies)) {
      this.data.companies = vault.companies.filter((c) => c && c.id && c.name);
    }
    this.data.deletedCompanyIds = Array.isArray(vault.deletedCompanyIds) ? vault.deletedCompanyIds : [];

    // Always preserve existing system_developer login accounts so developer is never locked out
    const systemDevelopers = this.data.users.filter(
      (u) => isSystemDeveloperRole(u) || (u.loginId.toLowerCase() === 'admin' && !u.companyId)
    );
    const incomingUsers = Array.isArray(vault.users)
      ? vault.users
          .filter(
            (u) =>
              u &&
              u.id &&
              u.loginId &&
              !isSystemDeveloperRole(u) &&
              !(u.loginId.toLowerCase() === 'admin' && !u.companyId)
          )
          .map((u) => ({
            ...u,
            role: normalizeUserRole(u.role, u.companyId, u.loginId),
          }))
      : [];
    this.data.users = [...systemDevelopers, ...incomingUsers];

    if (Array.isArray(vault.supervisors)) this.data.supervisors = vault.supervisors;
    if (Array.isArray(vault.drivers)) this.data.drivers = vault.drivers;
    if (Array.isArray(vault.counters)) this.data.counters = vault.counters;
    if (Array.isArray(vault.vehicles)) this.data.vehicles = vault.vehicles;
    if (Array.isArray(vault.routes)) this.data.routes = vault.routes;
    if (Array.isArray(vault.schedules)) this.data.schedules = vault.schedules;
    if (Array.isArray(vault.bookings)) this.data.bookings = vault.bookings;
    if (Array.isArray(vault.reconciliations)) this.data.reconciliations = vault.reconciliations;
    if (Array.isArray(vault.fuelEntries)) this.data.fuelEntries = vault.fuelEntries;
    if (vault.fuelSettings && typeof vault.fuelSettings === 'object') {
      this.data.fuelSettings = vault.fuelSettings;
    }
    if (vault.companySettings && typeof vault.companySettings === 'object') {
      this.data.companySettings = vault.companySettings;
    }
    if (vault.tripChartTemplates && typeof vault.tripChartTemplates === 'object') {
      this.data.tripChartTemplates = vault.tripChartTemplates;
    }
    if (vault.savedTripCharts && typeof vault.savedTripCharts === 'object') {
      this.data.savedTripCharts = vault.savedTripCharts;
    }
    if (vault.tripExpenses && typeof vault.tripExpenses === 'object') {
      this.data.tripExpenses = vault.tripExpenses;
    }
    if (vault.adminNotes && typeof vault.adminNotes === 'object') {
      this.data.adminNotes = vault.adminNotes;
    }
    if (vault.adminTodos && typeof vault.adminTodos === 'object') {
      this.data.adminTodos = vault.adminTodos;
    }
    if (vault.routeTimeSchedules && typeof vault.routeTimeSchedules === 'object') {
      this.data.routeTimeSchedules = vault.routeTimeSchedules;
    }
    if (vault.teamMessages && typeof vault.teamMessages === 'object') {
      this.data.teamMessages = vault.teamMessages;
    }
    if (vault.counterGeoMeta && typeof vault.counterGeoMeta === 'object') {
      this.data.counterGeoMeta = vault.counterGeoMeta;
    }
    if (vault.counterRouteMeta && typeof vault.counterRouteMeta === 'object') {
      this.data.counterRouteMeta = vault.counterRouteMeta;
    }
    if (vault.counterDepartureLogs && typeof vault.counterDepartureLogs === 'object') {
      this.data.counterDepartureLogs = vault.counterDepartureLogs;
    }
    if (vault.settings && typeof vault.settings === 'object') {
      this.data.settings = { ...this.data.settings, ...vault.settings };
    }

    this.removeFixedRoadCountersInData(this.data);
    this.hydrateCounterGeoInData(this.data);
    this.hydrateCounterRouteMetaInData(this.data);
    this.purgeOrphanedCompanyRecords(false);
    this.save();

    const totalRestored =
      (this.data.companies?.length || 0) +
      (this.data.vehicles?.length || 0) +
      (this.data.routes?.length || 0) +
      (this.data.schedules?.length || 0) +
      (this.data.bookings?.length || 0) +
      (this.data.fuelEntries?.length || 0);

    return {
      restoredCompanies: this.data.companies.length,
      totalRestored,
    };
  }

  // ADMIN NOTEPAD & TO-DO LIST (Strictly scoped per company & Manager-1)
  public getAdminNotes(companyId: string): AdminNote[] {
    if (!this.data.adminNotes) this.data.adminNotes = {};
    const list = this.data.adminNotes[companyId] || [];
    return [...list].sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }

  public createAdminNote(
    companyId: string,
    payload: {
      title: string;
      content: string;
      category?: AdminNoteCategory;
      isPinned?: boolean;
      isLocked?: boolean;
      createdByUserId: string;
      createdByName: string;
    }
  ): AdminNote {
    if (!this.data.adminNotes) this.data.adminNotes = {};
    if (!Array.isArray(this.data.adminNotes[companyId])) {
      this.data.adminNotes[companyId] = [];
    }
    const now = new Date().toISOString();
    const note: AdminNote = {
      id: `note-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      companyId,
      title: payload.title.trim().slice(0, 160),
      content: payload.content.trim().slice(0, 8000),
      category: payload.category || 'general',
      isPinned: Boolean(payload.isPinned),
      isLocked: Boolean(payload.isLocked),
      createdByUserId: payload.createdByUserId,
      createdByName: payload.createdByName,
      createdAt: now,
      updatedAt: now,
    };
    this.data.adminNotes[companyId].unshift(note);
    this.save();
    return note;
  }

  public updateAdminNote(
    companyId: string,
    noteId: string,
    updates: {
      title?: string;
      content?: string;
      category?: AdminNoteCategory;
      isPinned?: boolean;
      isLocked?: boolean;
    }
  ): AdminNote | null {
    const list = this.data.adminNotes?.[companyId];
    if (!Array.isArray(list)) return null;
    const note = list.find((n) => n.id === noteId);
    if (!note) return null;

    if (
      note.isLocked &&
      updates.isLocked !== false &&
      (updates.title !== undefined ||
        updates.content !== undefined ||
        updates.category !== undefined ||
        updates.isPinned !== undefined)
    ) {
      throw new Error('এই নোটটি লক করা আছে! পরিবর্তন করতে আগে আনলক করুন।');
    }

    if (updates.isLocked !== undefined) note.isLocked = Boolean(updates.isLocked);
    if (updates.title !== undefined) note.title = updates.title.trim().slice(0, 160);
    if (updates.content !== undefined) note.content = updates.content.trim().slice(0, 8000);
    if (updates.category !== undefined) note.category = updates.category;
    if (updates.isPinned !== undefined) note.isPinned = Boolean(updates.isPinned);
    note.updatedAt = new Date().toISOString();

    this.save();
    return note;
  }

  public deleteAdminNote(companyId: string, noteId: string): boolean {
    const list = this.data.adminNotes?.[companyId];
    if (!Array.isArray(list)) return false;
    const idx = list.findIndex((n) => n.id === noteId);
    if (idx === -1) return false;
    if (list[idx].isLocked) {
      throw new Error('লক করা নোট মুছে ফেলা যাবে না! আগে আনলক করুন।');
    }
    list.splice(idx, 1);
    this.save();
    return true;
  }

  public getAdminTodos(companyId: string): AdminTodo[] {
    if (!this.data.adminTodos) this.data.adminTodos = {};
    const list = this.data.adminTodos[companyId] || [];
    const priorityRank: Record<AdminTodoPriority, number> = { high: 0, medium: 1, low: 2 };
    return [...list].sort((a, b) => {
      if (a.isCompleted !== b.isCompleted) return a.isCompleted ? 1 : -1;
      const pinA = Boolean(a.isPinned);
      const pinB = Boolean(b.isPinned);
      if (pinA !== pinB) return pinA ? -1 : 1;
      const pDiff = (priorityRank[a.priority] ?? 1) - (priorityRank[b.priority] ?? 1);
      if (pDiff !== 0) return pDiff;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }

  public createAdminTodo(
    companyId: string,
    payload: {
      title: string;
      notes?: string;
      priority?: AdminTodoPriority;
      dueDate?: string;
      isPinned?: boolean;
      createdByUserId: string;
    }
  ): AdminTodo {
    if (!this.data.adminTodos) this.data.adminTodos = {};
    if (!Array.isArray(this.data.adminTodos[companyId])) {
      this.data.adminTodos[companyId] = [];
    }
    const now = new Date().toISOString();
    const todo: AdminTodo = {
      id: `todo-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      companyId,
      title: payload.title.trim().slice(0, 200),
      notes: payload.notes ? payload.notes.trim().slice(0, 1000) : '',
      priority: payload.priority || 'medium',
      dueDate: payload.dueDate ? payload.dueDate.trim().slice(0, 20) : '',
      isPinned: Boolean(payload.isPinned),
      isCompleted: false,
      createdByUserId: payload.createdByUserId,
      createdAt: now,
      updatedAt: now,
    };
    this.data.adminTodos[companyId].unshift(todo);
    this.save();
    return todo;
  }

  public updateAdminTodo(
    companyId: string,
    todoId: string,
    updates: {
      title?: string;
      notes?: string;
      priority?: AdminTodoPriority;
      dueDate?: string;
      isPinned?: boolean;
      isCompleted?: boolean;
    }
  ): AdminTodo | null {
    const list = this.data.adminTodos?.[companyId];
    if (!Array.isArray(list)) return null;
    const todo = list.find((t) => t.id === todoId);
    if (!todo) return null;

    if (updates.title !== undefined) todo.title = updates.title.trim().slice(0, 200);
    if (updates.notes !== undefined) todo.notes = updates.notes.trim().slice(0, 1000);
    if (updates.priority !== undefined) todo.priority = updates.priority;
    if (updates.dueDate !== undefined) todo.dueDate = updates.dueDate.trim().slice(0, 20);
    if (updates.isPinned !== undefined) todo.isPinned = Boolean(updates.isPinned);
    if (updates.isCompleted !== undefined) {
      todo.isCompleted = Boolean(updates.isCompleted);
      todo.completedAt = todo.isCompleted ? new Date().toISOString() : undefined;
    }
    todo.updatedAt = new Date().toISOString();

    this.save();
    return todo;
  }

  public deleteAdminTodo(companyId: string, todoId: string): boolean {
    const list = this.data.adminTodos?.[companyId];
    if (!Array.isArray(list)) return false;
    const idx = list.findIndex((t) => t.id === todoId);
    if (idx === -1) return false;
    list.splice(idx, 1);
    this.save();
    return true;
  }

  // ==========================================
  // ROUTE & BUS TIME MANAGEMENT DATABASE
  // ==========================================
  private normalizeStoppages(stoppages: Array<Partial<RouteStoppageTime>> = []): RouteStoppageTime[] {
    return stoppages
      .map((s, idx) => ({
        id: s.id && String(s.id).trim() ? String(s.id).trim() : `stp-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`,
        stopName: String(s.stopName || '').trim(),
        orderIndex: Number.isFinite(Number(s.orderIndex)) ? Number(s.orderIndex) : idx,
        offsetMinutes: Math.max(0, Math.round(Number(s.offsetMinutes) || 0)),
        haltMinutes: Math.max(0, Math.round(Number(s.haltMinutes) || 0)),
        notes: s.notes ? String(s.notes).trim().slice(0, 200) : undefined,
      }))
      .filter((s) => Boolean(s.stopName))
      .sort((a, b) => a.orderIndex - b.orderIndex || a.offsetMinutes - b.offsetMinutes)
      .map((s, idx) => ({ ...s, orderIndex: idx }));
  }

  public getRouteTimeSchedules(companyId: string): RouteTimeSchedule[] {
    if (!this.data.routeTimeSchedules) this.data.routeTimeSchedules = {};
    const list = this.data.routeTimeSchedules[companyId] || [];
    const toSortableMinutes = (rawTime: string): number => {
      const m = String(rawTime || '').trim().match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i);
      if (!m) return 9999;
      let h = Number(m[1]);
      const min = Number(m[2]);
      const mer = (m[3] || '').toUpperCase();
      if (mer === 'PM' && h < 12) h += 12;
      if (mer === 'AM' && h === 12) h = 0;
      return h * 60 + min;
    };
    return [...list].sort((a, b) => {
      if (a.direction !== b.direction) return a.direction === 'UP' ? -1 : 1;
      const diff = toSortableMinutes(a.departureTime) - toSortableMinutes(b.departureTime);
      if (diff !== 0) return diff;
      return a.routeName.localeCompare(b.routeName);
    });
  }

  public createRouteTimeSchedule(
    companyId: string,
    payload: {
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
      updatedBy?: string;
    }
  ): RouteTimeSchedule {
    if (!this.data.routeTimeSchedules) this.data.routeTimeSchedules = {};
    if (!Array.isArray(this.data.routeTimeSchedules[companyId])) {
      this.data.routeTimeSchedules[companyId] = [];
    }
    const now = new Date().toISOString();
    const stoppages = this.normalizeStoppages(payload.stoppages || []);
    const lastOffset = stoppages.length > 0 ? stoppages[stoppages.length - 1].offsetMinutes : 0;
    const totalDurationMinutes = Math.max(
      lastOffset,
      Math.round(Number(payload.totalDurationMinutes) || lastOffset || 120)
    );
    const delayMinutes = Math.max(0, Math.round(Number(payload.delayMinutes) || 0));
    const status: RouteTimeStatus =
      payload.status === 'cancelled'
        ? 'cancelled'
        : delayMinutes > 0 || payload.status === 'delayed'
        ? 'delayed'
        : 'on_time';

    const item: RouteTimeSchedule = {
      id: `rts-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      companyId,
      routeId: String(payload.routeId || '').trim() || 'custom',
      routeName: String(payload.routeName || '').trim().slice(0, 140),
      direction: payload.direction === 'DOWN' ? 'DOWN' : 'UP',
      departureTime: String(payload.departureTime || '').trim().slice(0, 32),
      coachLabel: payload.coachLabel ? String(payload.coachLabel).trim().slice(0, 60) : undefined,
      vehicleRegNo: payload.vehicleRegNo ? String(payload.vehicleRegNo).trim().slice(0, 60) : undefined,
      totalDurationMinutes,
      delayMinutes,
      status,
      delayReason: payload.delayReason ? String(payload.delayReason).trim().slice(0, 200) : undefined,
      stoppages,
      isActive: payload.isActive !== false,
      updatedBy: payload.updatedBy,
      createdAt: now,
      updatedAt: now,
    };

    this.data.routeTimeSchedules[companyId].push(item);
    this.save();
    return item;
  }

  public updateRouteTimeSchedule(
    companyId: string,
    scheduleId: string,
    updates: {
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
      updatedBy?: string;
    }
  ): RouteTimeSchedule | null {
    const list = this.data.routeTimeSchedules?.[companyId];
    if (!Array.isArray(list)) return null;
    const item = list.find((r) => r.id === scheduleId);
    if (!item) return null;

    if (updates.routeId !== undefined) item.routeId = String(updates.routeId || 'custom').trim();
    if (updates.routeName !== undefined) item.routeName = String(updates.routeName).trim().slice(0, 140) || item.routeName;
    if (updates.direction === 'UP' || updates.direction === 'DOWN') item.direction = updates.direction;
    if (updates.departureTime !== undefined) item.departureTime = String(updates.departureTime).trim().slice(0, 32) || item.departureTime;
    if (updates.coachLabel !== undefined) item.coachLabel = String(updates.coachLabel).trim().slice(0, 60) || undefined;
    if (updates.vehicleRegNo !== undefined) item.vehicleRegNo = String(updates.vehicleRegNo).trim().slice(0, 60) || undefined;
    if (updates.stoppages !== undefined) {
      item.stoppages = this.normalizeStoppages(updates.stoppages);
    }
    const lastOffset = item.stoppages.length > 0 ? item.stoppages[item.stoppages.length - 1].offsetMinutes : 0;
    if (updates.totalDurationMinutes !== undefined) {
      item.totalDurationMinutes = Math.max(lastOffset, Math.round(Number(updates.totalDurationMinutes) || 0));
    } else if (lastOffset > item.totalDurationMinutes) {
      item.totalDurationMinutes = lastOffset;
    }
    if (updates.delayMinutes !== undefined) {
      item.delayMinutes = Math.max(0, Math.round(Number(updates.delayMinutes) || 0));
    }
    if (updates.status !== undefined) {
      item.status = updates.status;
    } else if (updates.delayMinutes !== undefined && item.status !== 'cancelled') {
      item.status = item.delayMinutes > 0 ? 'delayed' : 'on_time';
    }
    if (item.status === 'on_time') {
      item.delayMinutes = 0;
    }
    if (updates.delayReason !== undefined) {
      item.delayReason = String(updates.delayReason).trim().slice(0, 200) || undefined;
    }
    if (updates.isActive !== undefined) item.isActive = Boolean(updates.isActive);
    if (updates.updatedBy) item.updatedBy = updates.updatedBy;
    item.updatedAt = new Date().toISOString();

    this.save();
    return item;
  }

  public deleteRouteTimeSchedule(companyId: string, scheduleId: string): boolean {
    const list = this.data.routeTimeSchedules?.[companyId];
    if (!Array.isArray(list)) return false;
    const idx = list.findIndex((r) => r.id === scheduleId);
    if (idx === -1) return false;
    list.splice(idx, 1);
    this.save();
    return true;
  }

  public seedRouteTimeSchedulesFromRoutes(
    companyId: string,
    updatedBy: string
  ): { createdCount: number; schedules: RouteTimeSchedule[] } {
    if (!this.data.routeTimeSchedules) this.data.routeTimeSchedules = {};
    if (!Array.isArray(this.data.routeTimeSchedules[companyId])) {
      this.data.routeTimeSchedules[companyId] = [];
    }
    const existing = this.data.routeTimeSchedules[companyId];
    const companyRoutes = this.getRoutes(companyId).filter((r) => r.status !== 'inactive');
    const companySchedules = this.getSchedules(companyId);

    const existingKeys = new Set(
      existing.map((e) => `${e.routeId}::${e.direction}::${e.departureTime.trim().toLowerCase()}`)
    );

    const template = this.getTripChartTemplate(companyId);
    const templateTimesByRouteId = new Map<string, string[]>();
    for (const sec of template.sections || []) {
      for (const row of sec.rows || []) {
        const rid = row.routeId || sec.defaultRouteId;
        if (rid && row.departureTime) {
          const arr = templateTimesByRouteId.get(rid) || [];
          if (!arr.includes(row.departureTime)) {
            arr.push(row.departureTime);
          }
          templateTimesByRouteId.set(rid, arr);
        }
      }
    }

    let createdCount = 0;
    const now = new Date().toISOString();

    for (const route of companyRoutes) {
      const dir: 'UP' | 'DOWN' = route.direction === 'DOWN' ? 'DOWN' : 'UP';
      const routeScheduleTimes = companySchedules
        .filter((s) => s.routeId === route.id && s.departureTime)
        .map((s) => s.departureTime.trim());
      const templateTimes = templateTimesByRouteId.get(route.id) || [];

      const uniqueTimes = Array.from(
        new Set(
          routeScheduleTimes.length > 0
            ? routeScheduleTimes
            : templateTimes.length > 0
            ? templateTimes.slice(0, 6)
            : ['07:00 AM', '11:00 AM', '03:00 PM']
        )
      );

      const orderedStops = [
        route.origin,
        ...(Array.isArray(route.intermediateStops) ? route.intermediateStops : []),
        route.destination,
      ]
        .map((s) => String(s || '').trim())
        .filter(Boolean);

      const dedupedStops: string[] = [];
      for (const st of orderedStops) {
        if (dedupedStops[dedupedStops.length - 1] !== st) dedupedStops.push(st);
      }

      const estimatedTotalMins = route.distanceKm && route.distanceKm > 0
        ? Math.max(60, Math.round((route.distanceKm / 45) * 60))
        : Math.max(90, (dedupedStops.length - 1) * 25);

      const stoppages: RouteStoppageTime[] = dedupedStops.map((stopName, idx) => {
        const ratio = dedupedStops.length > 1 ? idx / (dedupedStops.length - 1) : 0;
        const offsetMinutes = idx === 0 ? 0 : Math.round((estimatedTotalMins * ratio) / 5) * 5;
        const isTerminal = idx === 0 || idx === dedupedStops.length - 1;
        return {
          id: `stp-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`,
          stopName,
          orderIndex: idx,
          offsetMinutes,
          haltMinutes: isTerminal ? 0 : 2,
        };
      });

      uniqueTimes.forEach((depTime, tIdx) => {
        const key = `${route.id}::${dir}::${depTime.toLowerCase()}`;
        if (existingKeys.has(key)) return;
        existingKeys.add(key);

        const item: RouteTimeSchedule = {
          id: `rts-${Date.now()}-${createdCount}-${Math.floor(100 + Math.random() * 900)}`,
          companyId,
          routeId: route.id,
          routeName: route.name,
          direction: dir,
          departureTime: depTime,
          coachLabel: `ট্রিপ-${tIdx + 1}`,
          totalDurationMinutes: estimatedTotalMins,
          delayMinutes: 0,
          status: 'on_time',
          stoppages: stoppages.map((s) => ({
            ...s,
            id: `stp-${Date.now()}-${createdCount}-${s.orderIndex}-${Math.floor(Math.random() * 1000)}`,
          })),
          isActive: true,
          updatedBy,
          createdAt: now,
          updatedAt: now,
        };
        existing.push(item);
        createdCount++;
      });
    }

    if (createdCount > 0) {
      this.save();
    }

    return {
      createdCount,
      schedules: this.getRouteTimeSchedules(companyId),
    };
  }

  // ==========================================
  // COUNTER GEO COORDINATES & DEPARTURE NOW-TIME LOGS
  // ==========================================
  public upsertCounterGeo(
    companyId: string,
    counterId: string,
    geo: Partial<CounterGeoPoint> & { clearCoords?: boolean }
  ): CounterGeoPoint | null {
    if (!companyId || !counterId) return null;
    if (!this.data.counterGeoMeta) this.data.counterGeoMeta = {};
    if (!this.data.counterGeoMeta[companyId]) this.data.counterGeoMeta[companyId] = {};

    const prev = this.data.counterGeoMeta[companyId][counterId] || {};
    const next: CounterGeoPoint = { ...prev };

    if (geo.clearCoords) {
      delete next.lat;
      delete next.lng;
    } else if (
      typeof geo.lat === 'number' &&
      Number.isFinite(geo.lat) &&
      typeof geo.lng === 'number' &&
      Number.isFinite(geo.lng)
    ) {
      next.lat = Number(geo.lat.toFixed(6));
      next.lng = Number(geo.lng.toFixed(6));
    }

    if (
      typeof geo.estimatedMinutesFromOrigin === 'number' &&
      Number.isFinite(geo.estimatedMinutesFromOrigin)
    ) {
      next.estimatedMinutesFromOrigin = Math.max(0, Math.round(geo.estimatedMinutesFromOrigin));
    }
    if (
      typeof geo.estimatedDistanceKm === 'number' &&
      Number.isFinite(geo.estimatedDistanceKm)
    ) {
      next.estimatedDistanceKm = Math.max(0, Math.round(geo.estimatedDistanceKm * 10) / 10);
    }

    this.data.counterGeoMeta[companyId][counterId] = next;

    const targetCounter = this.data.counters.find(
      (c) => c.id === counterId && c.companyId === companyId
    );
    if (targetCounter) {
      if (typeof next.lat === 'number' && typeof next.lng === 'number') {
        targetCounter.lat = next.lat;
        targetCounter.lng = next.lng;
      } else if (geo.clearCoords) {
        delete targetCounter.lat;
        delete targetCounter.lng;
      }
      if (typeof next.estimatedMinutesFromOrigin === 'number') {
        targetCounter.estimatedMinutesFromOrigin = next.estimatedMinutesFromOrigin;
      }
      if (typeof next.estimatedDistanceKm === 'number') {
        targetCounter.estimatedDistanceKm = next.estimatedDistanceKm;
      }
    }

    this.save();
    return next;
  }

  public syncCounterRouteMeta(
    companyId: string,
    counterId: string,
    shouldSave: boolean = true
  ): CounterRouteMeta | null {
    if (!companyId || !counterId) return null;
    if (!this.data.counterRouteMeta) this.data.counterRouteMeta = {};
    if (!this.data.counterRouteMeta[companyId]) this.data.counterRouteMeta[companyId] = {};

    const targetCounter = this.data.counters.find(
      (c) => c.id === counterId && c.companyId === companyId
    );
    if (!targetCounter) return null;

    const validRouteIds = new Set(
      this.getRoutes(companyId).map((r) => r.id)
    );
    const cleanRouteIds = Array.isArray(targetCounter.routeIds)
      ? Array.from(
          new Set(
            targetCounter.routeIds
              .map((rid) => String(rid || '').trim())
              .filter((rid) => Boolean(rid) && validRouteIds.has(rid))
          )
        )
      : [];

    if (cleanRouteIds.length > 0) {
      targetCounter.routeIds = cleanRouteIds;
    } else {
      delete targetCounter.routeIds;
    }

    const nextMeta: CounterRouteMeta = {
      routeIds: cleanRouteIds,
      ...(typeof targetCounter.serialNumber === 'number' && Number.isFinite(targetCounter.serialNumber)
        ? { serialNumber: targetCounter.serialNumber }
        : {}),
      updatedAt: new Date().toISOString(),
    };

    this.data.counterRouteMeta[companyId][counterId] = nextMeta;
    if (shouldSave) {
      this.save();
    }
    return nextMeta;
  }

  public syncCompanyCountersRouteMeta(companyId: string, shouldSave: boolean = true): void {
    if (!companyId) return;
    for (const c of this.getCounters(companyId)) {
      this.syncCounterRouteMeta(companyId, c.id, false);
    }
    if (shouldSave) {
      this.save();
    }
  }

  public batchSaveCounterEtas(
    companyId: string,
    items: Array<{
      counterId: string;
      estimatedMinutesFromOrigin: number;
      estimatedDistanceKm?: number;
    }>
  ): number {
    if (!companyId || !Array.isArray(items) || items.length === 0) return 0;
    if (!this.data.counterGeoMeta) this.data.counterGeoMeta = {};
    if (!this.data.counterGeoMeta[companyId]) this.data.counterGeoMeta[companyId] = {};

    let updatedCount = 0;
    for (const item of items) {
      if (!item?.counterId) continue;
      const counter = this.data.counters.find(
        (c) => c.id === item.counterId && c.companyId === companyId
      );
      if (!counter) continue;

      const mins = Math.max(0, Math.round(Number(item.estimatedMinutesFromOrigin) || 0));
      const distKm =
        typeof item.estimatedDistanceKm === 'number' && Number.isFinite(item.estimatedDistanceKm)
          ? Math.max(0, Math.round(item.estimatedDistanceKm * 10) / 10)
          : undefined;

      const prev = this.data.counterGeoMeta[companyId][counter.id] || {};
      this.data.counterGeoMeta[companyId][counter.id] = {
        ...prev,
        estimatedMinutesFromOrigin: mins,
        ...(distKm !== undefined ? { estimatedDistanceKm: distKm } : {}),
      };
      counter.estimatedMinutesFromOrigin = mins;
      if (distKm !== undefined) {
        counter.estimatedDistanceKm = distKm;
      }
      updatedCount++;
    }

    if (updatedCount > 0) {
      this.save();
    }
    return updatedCount;
  }

  public getCounterDepartureLogs(
    companyId: string,
    filters?: {
      date?: string;
      vehicleRegNo?: string;
      scheduleId?: string;
      direction?: 'UP' | 'DOWN';
    }
  ): CounterDepartureLog[] {
    if (!this.data.counterDepartureLogs) this.data.counterDepartureLogs = {};
    const list = this.data.counterDepartureLogs[companyId] || [];
    const vehQuery = filters?.vehicleRegNo?.trim().toLowerCase() || '';

    return list
      .filter((log) => {
        if (filters?.date && log.date !== filters.date) return false;
        if (filters?.scheduleId && log.scheduleId !== filters.scheduleId) return false;
        if (filters?.direction && log.direction !== filters.direction) return false;
        if (vehQuery && !log.vehicleRegNo.toLowerCase().includes(vehQuery)) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return b.updatedAt.localeCompare(a.updatedAt);
      });
  }

  public upsertCounterDepartureLog(
    companyId: string,
    payload: Omit<CounterDepartureLog, 'id' | 'companyId' | 'updatedAt'>
  ): { log: CounterDepartureLog; isUpdate: boolean } {
    if (!this.data.counterDepartureLogs) this.data.counterDepartureLogs = {};
    if (!Array.isArray(this.data.counterDepartureLogs[companyId])) {
      this.data.counterDepartureLogs[companyId] = [];
    }
    const list = this.data.counterDepartureLogs[companyId];
    const nowIso = new Date().toISOString();

    const existing = list.find(
      (item) =>
        item.date === payload.date &&
        item.scheduleId === payload.scheduleId &&
        item.counterId === payload.counterId
    );

    if (existing) {
      existing.tripNo = payload.tripNo;
      existing.vehicleRegNo = payload.vehicleRegNo;
      existing.routeId = payload.routeId;
      existing.routeName = payload.routeName;
      existing.direction = payload.direction;
      existing.counterName = payload.counterName;
      existing.counterCode = payload.counterCode;
      existing.scheduledDepartureTime = payload.scheduledDepartureTime;
      existing.estimatedMinutesFromOrigin = payload.estimatedMinutesFromOrigin;
      existing.estimatedCounterTime = payload.estimatedCounterTime;
      existing.actualDepartureTime = payload.actualDepartureTime;
      existing.actualDepartureIso = payload.actualDepartureIso;
      existing.delayMinutes = payload.delayMinutes;
      existing.status = payload.status;
      existing.note = payload.note;
      existing.recordedById = payload.recordedById;
      existing.recordedByName = payload.recordedByName;
      existing.recordedByRole = payload.recordedByRole;
      existing.updatedAt = nowIso;
      this.save();
      return { log: existing, isUpdate: true };
    }

    const created: CounterDepartureLog = {
      id: `dlog-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      companyId,
      ...payload,
      updatedAt: nowIso,
    };
    list.push(created);
    if (list.length > 2500) {
      this.data.counterDepartureLogs[companyId] = list
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, 2200);
    }
    this.save();
    return { log: created, isUpdate: false };
  }

  public deleteCounterDepartureLog(companyId: string, logId: string): CounterDepartureLog | null {
    const list = this.data.counterDepartureLogs?.[companyId];
    if (!Array.isArray(list)) return null;
    const idx = list.findIndex((item) => item.id === logId);
    if (idx === -1) return null;
    const [removed] = list.splice(idx, 1);
    this.save();
    return removed || null;
  }

  // ==========================================
  // UNIFIED GROUP MESSAGING & URGENT ALERTS
  // ==========================================
  private unlinkChatUploadFile(companyId: string, attachmentUrl?: string): void {
    if (!attachmentUrl || typeof attachmentUrl !== 'string') return;
    const prefix = `/api/chat-files/${companyId}/`;
    if (!attachmentUrl.startsWith(prefix)) return;
    const rawFileName = attachmentUrl.slice(prefix.length).split('?')[0];
    const safeFileName = path.basename(rawFileName);
    if (!safeFileName || safeFileName === '.' || safeFileName === '..') return;
    const targetPath = path.join(DATA_DIR, 'chat-uploads', path.basename(companyId), safeFileName);
    try {
      if (fs.existsSync(targetPath)) {
        fs.unlinkSync(targetPath);
      }
    } catch {}
  }

  public getTeamMessages(companyId: string, sinceIso?: string): TeamMessage[] {
    if (!this.data.teamMessages) this.data.teamMessages = {};
    const list = this.data.teamMessages[companyId] || [];
    const filtered = sinceIso
      ? list.filter((m) => m.createdAt > sinceIso)
      : list;
    return [...filtered].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  public createTeamMessage(
    companyId: string,
    payload: {
      id?: string;
      senderId: string;
      senderName: string;
      senderRole: UserRole;
      senderRoleLabel?: string;
      text: string;
      priority?: TeamMessagePriority;
      isPinned?: boolean;
      routeId?: string;
      routeName?: string;
      tripTime?: string;
      attachment?: TeamMessageAttachment;
    }
  ): { message: TeamMessage; created: boolean } {
    if (!this.data.teamMessages) this.data.teamMessages = {};
    if (!Array.isArray(this.data.teamMessages[companyId])) {
      this.data.teamMessages[companyId] = [];
    }
    const list = this.data.teamMessages[companyId];

    if (payload.id) {
      const existing = list.find((m) => m.id === payload.id);
      if (existing) {
        return { message: existing, created: false };
      }
    }

    const now = new Date().toISOString();
    const message: TeamMessage = {
      id: payload.id || `msg-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      companyId,
      senderId: payload.senderId,
      senderName: payload.senderName.trim().slice(0, 80),
      senderRole: payload.senderRole,
      senderRoleLabel: payload.senderRoleLabel,
      text: (payload.text || '').trim().slice(0, 1000),
      priority: payload.priority === 'urgent' ? 'urgent' : 'normal',
      isPinned: Boolean(payload.isPinned),
      routeId: payload.routeId ? String(payload.routeId).trim() : undefined,
      routeName: payload.routeName ? String(payload.routeName).trim().slice(0, 120) : undefined,
      tripTime: payload.tripTime ? String(payload.tripTime).trim().slice(0, 32) : undefined,
      attachment: payload.attachment,
      createdAt: now,
    };

    list.push(message);
    if (list.length > 500) {
      const pinned = list.filter((m) => m.isPinned);
      const unpinned = list.filter((m) => !m.isPinned).slice(-450);
      this.data.teamMessages[companyId] = [...pinned, ...unpinned].sort((a, b) =>
        a.createdAt.localeCompare(b.createdAt)
      );
    }

    this.save();
    return { message, created: true };
  }

  public togglePinTeamMessage(
    companyId: string,
    messageId: string,
    isPinned?: boolean
  ): TeamMessage | null {
    const list = this.data.teamMessages?.[companyId];
    if (!Array.isArray(list)) return null;
    const msg = list.find((m) => m.id === messageId);
    if (!msg) return null;
    msg.isPinned = isPinned !== undefined ? Boolean(isPinned) : !msg.isPinned;
    msg.updatedAt = new Date().toISOString();
    this.save();
    return msg;
  }

  public deleteTeamMessage(companyId: string, messageId: string): boolean {
    const list = this.data.teamMessages?.[companyId];
    if (!Array.isArray(list)) return false;
    const idx = list.findIndex((m) => m.id === messageId);
    if (idx === -1) return false;
    const [removed] = list.splice(idx, 1);
    const stillReferenced =
      removed?.attachment?.url &&
      list.some((m) => m.attachment?.url === removed.attachment?.url);
    if (!stillReferenced) {
      this.unlinkChatUploadFile(companyId, removed?.attachment?.url);
    }
    this.save();
    return true;
  }

  public pruneTeamMessagesBeforeDate(
    companyId: string,
    cutoffDhakaDate: string
  ): { deletedCount: number; remainingCount: number } {
    if (!this.data.teamMessages) this.data.teamMessages = {};
    const list = this.data.teamMessages[companyId] || [];
    if (list.length === 0) {
      return { deletedCount: 0, remainingCount: 0 };
    }

    const kept: TeamMessage[] = [];
    const removed: TeamMessage[] = [];

    for (const msg of list) {
      const msgDate = getDhakaDateKeyFromIso(msg.createdAt);
      if (msgDate && msgDate < cutoffDhakaDate) {
        removed.push(msg);
      } else {
        kept.push(msg);
      }
    }

    if (removed.length === 0) {
      return { deletedCount: 0, remainingCount: kept.length };
    }

    const activeUrls = new Set(
      kept.map((m) => m.attachment?.url).filter((u): u is string => Boolean(u))
    );
    for (const oldMsg of removed) {
      const u = oldMsg.attachment?.url;
      if (u && !activeUrls.has(u)) {
        this.unlinkChatUploadFile(companyId, u);
      }
    }

    this.data.teamMessages[companyId] = kept;
    this.save();
    return {
      deletedCount: removed.length,
      remainingCount: kept.length,
    };
  }

  // ==========================================
  // DEMO PORTAL CONFIG, SEEDING & INBOX LEADS
  // ==========================================
  public getDemoPortalConfig(): DemoPortalConfig {
    this.data.demoPortalConfig = {
      ...getDefaultDemoPortalConfig(),
      ...(this.data.demoPortalConfig || {}),
    };
    return { ...this.data.demoPortalConfig };
  }

  public updateDemoPortalConfig(patch: Partial<DemoPortalConfig>): DemoPortalConfig {
    const current = this.getDemoPortalConfig();
    const cleanSlug = patch.demoSlug !== undefined
      ? sanitizeSlugInput(patch.demoSlug) || 'transport-org'
      : current.demoSlug || 'transport-org';
    const nextMode =
      patch.trialDurationMode === '1_hour' ||
      patch.trialDurationMode === '3_days' ||
      patch.trialDurationMode === 'unlimited'
        ? patch.trialDurationMode
        : current.trialDurationMode;

    const updated: DemoPortalConfig = {
      ...current,
      enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : current.enabled,
      demoSlug: cleanSlug,
      externalUrl:
        patch.externalUrl !== undefined
          ? String(patch.externalUrl).trim() || current.externalUrl
          : current.externalUrl,
      buttonLabel:
        patch.buttonLabel !== undefined
          ? String(patch.buttonLabel).trim().slice(0, 40) || 'ডেমো কোম্পানি'
          : current.buttonLabel,
      trialDurationMode: nextMode,
      ownerName:
        patch.ownerName !== undefined
          ? String(patch.ownerName).trim().slice(0, 80)
          : current.ownerName,
      ownerPhone:
        patch.ownerPhone !== undefined
          ? String(patch.ownerPhone).trim().slice(0, 30)
          : current.ownerPhone,
      whatsappNumber:
        patch.whatsappNumber !== undefined
          ? String(patch.whatsappNumber).trim().slice(0, 30)
          : current.whatsappNumber,
      subscriptionOfferNote:
        patch.subscriptionOfferNote !== undefined
          ? String(patch.subscriptionOfferNote).trim().slice(0, 400)
          : current.subscriptionOfferNote,
      customAdminGuideNote:
        patch.customAdminGuideNote !== undefined
          ? String(patch.customAdminGuideNote).trim().slice(0, 1500)
          : current.customAdminGuideNote,
      customEmployeeGuideNote:
        patch.customEmployeeGuideNote !== undefined
          ? String(patch.customEmployeeGuideNote).trim().slice(0, 1500)
          : current.customEmployeeGuideNote,
      updatedAt: new Date().toISOString(),
    };

    this.data.demoPortalConfig = updated;
    this.save();
    return { ...updated };
  }

  public isDemoCompany(company?: StoredCompany | null): boolean {
    if (!company) return false;
    const cfg = this.getDemoPortalConfig();
    const targetSlug = (cfg.demoSlug || 'transport-org').toLowerCase();
    return (
      company.slug?.toLowerCase() === targetSlug ||
      company.id === 'cmp-demo-transport-org' ||
      company.slug?.toLowerCase() === 'transport-org'
    );
  }

  public ensureDemoCompanySeeded(requestedSlug?: string): StoredCompany | undefined {
    const cfg = this.getDemoPortalConfig();
    const targetSlug = sanitizeSlugInput(requestedSlug || cfg.demoSlug || 'transport-org') || 'transport-org';
    const existing = this.getCompanies().find(
      (c) =>
        c.slug?.toLowerCase() === targetSlug.toLowerCase() ||
        c.id === 'cmp-demo-transport-org'
    );

    let changed = false;
    let demoCompany = existing;

    if (!demoCompany) {
      const nowIso = new Date().toISOString();
      const adminSalt = generateSalt();
      const companyId = 'cmp-demo-transport-org';
      const created: StoredCompany = {
        id: companyId,
        name: 'Transport Org (ডেমো কোম্পানি)',
        slug: targetSlug,
        companyCode: 'DEMO26',
        address: 'মাদারীপুর — গুলিস্তান (ঢাকা) হাইওয়ে করিডোর',
        phone: cfg.ownerPhone || '01711-000000',
        subscriptionExpiry: '2099-12-31',
        adminLoginId: 'demo-admin',
        adminPinHash: hashPin('1234', adminSalt),
        adminPinSalt: adminSalt,
        adminCredentialClaimed: true,
        loginConfig: {
          authMode: 'both',
          requireCompanyCodeOnGlobal: false,
          customHeadline: 'সোশ্যাল মিডিয়া ডেমো ও ট্রায়াল পোর্টাল · এক ক্লিকে সব রোল টেস্ট করুন',
          customNotice: 'ডেমো পোর্টালে বুকিং, রোড বুকিং, ফুয়েল ও ওয়েবিল সম্পূর্ণ সচল রয়েছে।',
        },
        status: 'active',
        createdAt: nowIso,
      };
      this.data.companies.push(created);
      demoCompany = created;
      changed = true;
    }

    const companyId = demoCompany.id;
    const nowIso = new Date().toISOString();
    const todayDhaka = getDhakaDateKeyFromIso(nowIso) || nowIso.slice(0, 10);

    // Ensure at least 1 UP and 1 DOWN master booking counter + road counters
    let companyCounters = this.data.counters.filter((c) => c.companyId === companyId && c.status === 'active');
    let upMaster = companyCounters.find((c) => c.counterType === 'master_booking' && c.tripDirection === 'UP');
    let downMaster = companyCounters.find((c) => c.counterType === 'master_booking' && c.tripDirection === 'DOWN');

    if (!upMaster) {
      upMaster = {
        id: `cnt-demo-up-${companyId.slice(-6)}`,
        companyId,
        name: 'নতুন বাসস্ট্যান্ড কাউন্টার (আপ)',
        code: 'UP-01',
        counterType: 'master_booking',
        tripDirection: 'UP',
        address: 'মাদারীপুর নতুন বাসস্ট্যান্ড',
        phone: '01711-110001',
        seatColor: '#2563eb',
        passengerFare: 350,
        commissionPercent: 10,
        status: 'active',
        createdAt: nowIso,
      };
      this.data.counters.push(upMaster);
      changed = true;
    }
    if (!downMaster) {
      downMaster = {
        id: `cnt-demo-dn-${companyId.slice(-6)}`,
        companyId,
        name: 'গুলিস্তান কাউন্টার (ডাউন)',
        code: 'DN-01',
        counterType: 'master_booking',
        tripDirection: 'DOWN',
        address: 'গুলিস্তান ফুলবাড়িয়া বাস টার্মিনাল',
        phone: '01711-110002',
        seatColor: '#16a34a',
        passengerFare: 350,
        commissionPercent: 10,
        status: 'active',
        createdAt: nowIso,
      };
      this.data.counters.push(downMaster);
      changed = true;
    }

    // Ensure UP & DOWN routes exist
    const companyRoutes = this.data.routes.filter((r) => r.companyId === companyId && r.status === 'active');
    let upRoute = companyRoutes.find((r) => r.direction === 'UP');
    let downRoute = companyRoutes.find((r) => r.direction === 'DOWN');

    if (!upRoute) {
      upRoute = {
        id: `rte-demo-up-${companyId.slice(-6)}`,
        companyId,
        routeNumber: 1,
        name: 'মাদারীপুর — গুলিস্তান (আপ)',
        origin: 'মাদারীপুর নতুন বাসস্ট্যান্ড',
        destination: 'গুলিস্তান (ঢাকা)',
        intermediateStops: ['মস্তফাপুর', 'টেকেরহাট', 'ভাঙ্গা', 'মাওয়া'],
        direction: 'UP',
        baseFare: 350,
        distanceKm: 118,
        status: 'active',
        createdAt: nowIso,
      };
      this.data.routes.push(upRoute);
      changed = true;
    }
    if (!downRoute) {
      downRoute = {
        id: `rte-demo-dn-${companyId.slice(-6)}`,
        companyId,
        routeNumber: 2,
        name: 'গুলিস্তান — মাদারীপুর (ডাউন)',
        origin: 'গুলিস্তান (ঢাকা)',
        destination: 'মাদারীপুর নতুন বাসস্ট্যান্ড',
        intermediateStops: ['মাওয়া', 'ভাঙ্গা', 'টেকেরহাট', 'মস্তফাপুর'],
        direction: 'DOWN',
        baseFare: 350,
        distanceKm: 118,
        status: 'active',
        createdAt: nowIso,
      };
      this.data.routes.push(downRoute);
      changed = true;
    }

    // Ensure demo vehicles, supervisors, drivers exist
    let companyVehicles = this.data.vehicles.filter((v) => v.companyId === companyId && v.status === 'active');
    if (companyVehicles.length === 0) {
      const v1: Vehicle = {
        id: `veh-demo-1-${companyId.slice(-6)}`,
        companyId,
        regNo: 'ঢাকা মেট্রো-ব ১১-০১৬৩',
        seatCapacity: 45,
        hasEngineCoverSeats: true,
        ownerName: 'কামাল হোসেন (পরিচালক)',
        ownerPhone: '01711-220001',
        driverName: 'মোঃ রফিক মিয়া',
        model: 'Hino 1J AC/Non-AC',
        status: 'active',
        createdAt: nowIso,
      };
      const v2: Vehicle = {
        id: `veh-demo-2-${companyId.slice(-6)}`,
        companyId,
        regNo: 'ঢাকা মেট্রো-ব ১১-১৮৭৭',
        seatCapacity: 45,
        hasEngineCoverSeats: true,
        ownerName: 'বিপ্লব ভূঁইয়া (পরিচালক)',
        ownerPhone: '01711-220002',
        driverName: 'মোঃ সোহেল রানা',
        model: 'Ashok Leyland 51',
        status: 'active',
        createdAt: nowIso,
      };
      this.data.vehicles.push(v1, v2);
      companyVehicles = [v1, v2];
      changed = true;
    }

    if (!this.data.supervisors.some((s) => s.companyId === companyId)) {
      this.data.supervisors.push(
        {
          id: `sup-demo-1-${companyId.slice(-6)}`,
          companyId,
          name: 'মোঃ শরিফুল ইসলাম',
          phone: '01711-330001',
          status: 'active',
          totalTrips: 12,
          createdAt: nowIso,
        },
        {
          id: `sup-demo-2-${companyId.slice(-6)}`,
          companyId,
          name: 'মোঃ আরিফ হোসেন',
          phone: '01711-330002',
          status: 'active',
          totalTrips: 8,
          createdAt: nowIso,
        }
      );
      changed = true;
    }

    if (!this.data.drivers.some((d) => d.companyId === companyId)) {
      this.data.drivers.push(
        {
          id: `drv-demo-1-${companyId.slice(-6)}`,
          companyId,
          name: 'মোঃ রফিক মিয়া',
          phone: '01711-440001',
          status: 'active',
          totalTrips: 14,
          createdAt: nowIso,
        },
        {
          id: `drv-demo-2-${companyId.slice(-6)}`,
          companyId,
          name: 'মোঃ সোহেল রানা',
          phone: '01711-440002',
          status: 'active',
          totalTrips: 10,
          createdAt: nowIso,
        }
      );
      changed = true;
    }

    // Ensure today's UP and DOWN trips exist so Booking / Waybill / Dashboard immediately work
    const todaySchedules = this.data.schedules.filter(
      (s) => s.companyId === companyId && s.date === todayDhaka
    );
    if (todaySchedules.length === 0 && companyVehicles.length > 0) {
      const vUp = companyVehicles[0];
      const vDn = companyVehicles[1] || companyVehicles[0];
      const prefix = getCompanyPrefix(demoCompany.name, companyId);
      const compactDate = todayDhaka.replace(/-/g, '');
      const upTripId = `sch-demo-up-${compactDate}`;
      const dnTripId = `sch-demo-dn-${compactDate}`;
      this.data.schedules.push(
        {
          id: upTripId,
          companyId,
          tripNo: `${prefix}-UP-${compactDate}-01`,
          date: todayDhaka,
          departureTime: '07:30 AM',
          vehicleId: vUp.id,
          vehicleRegNo: vUp.regNo,
          vehicleOwnerName: vUp.ownerName,
          seatCapacity: vUp.seatCapacity,
          hasEngineCoverSeats: vUp.hasEngineCoverSeats ?? true,
          routeId: upRoute.id,
          routeNumber: upRoute.routeNumber || 1,
          routeName: upRoute.name,
          supervisor: 'মোঃ শরিফুল ইসলাম',
          supervisorPhone: '01711-330001',
          driver: vUp.driverName || 'মোঃ রফিক মিয়া',
          direction: 'UP',
          fare: upRoute.baseFare || 350,
          isNightHold: false,
          status: 'scheduled',
          reconciled: false,
          totalBookedSeats: 4,
          totalSeatCollection: 1260,
          totalCargoCollection: 100,
          totalCollection: 1360,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: dnTripId,
          companyId,
          tripNo: `${prefix}-DN-${compactDate}-01`,
          date: todayDhaka,
          departureTime: '02:00 PM',
          vehicleId: vDn.id,
          vehicleRegNo: vDn.regNo,
          vehicleOwnerName: vDn.ownerName,
          seatCapacity: vDn.seatCapacity,
          hasEngineCoverSeats: vDn.hasEngineCoverSeats ?? true,
          routeId: downRoute.id,
          routeNumber: downRoute.routeNumber || 2,
          routeName: downRoute.name,
          supervisor: 'মোঃ আরিফ হোসেন',
          supervisorPhone: '01711-330002',
          driver: vDn.driverName || 'মোঃ সোহেল রানা',
          direction: 'DOWN',
          fare: downRoute.baseFare || 350,
          isNightHold: false,
          status: 'scheduled',
          reconciled: false,
          totalBookedSeats: 2,
          totalSeatCollection: 630,
          totalCargoCollection: 0,
          totalCollection: 630,
          createdAt: nowIso,
          updatedAt: nowIso,
        }
      );

      this.data.bookings.push(
        {
          id: `bkg-demo-1-${compactDate}`,
          companyId,
          ticketNo: `${prefix}-UP-${compactDate}-D101`,
          scheduleId: upTripId,
          tripNo: `${prefix}-UP-${compactDate}-01`,
          tripDate: todayDhaka,
          tripTime: '07:30 AM',
          vehicleRegNo: vUp.regNo,
          routeName: upRoute.name,
          direction: 'UP',
          counterId: upMaster.id,
          counterName: upMaster.name,
          counterCode: upMaster.code,
          counterColor: upMaster.seatColor,
          bookedByUserId: 'demo-seed',
          bookedByUserName: upMaster.name,
          passengerName: 'আরিফুল ইসলাম (ডেমো যাত্রী)',
          passengerPhone: '01712-000001',
          boardingPoint: upMaster.name,
          destination: 'গুলিস্তান (ঢাকা)',
          seatNumbers: ['A1', 'A2', 'B1', 'B2'],
          totalSeats: 4,
          farePerSeat: 350,
          grossSeatFare: 1400,
          commissionPercent: 10,
          commissionAmount: 140,
          seatFare: 1260,
          cargoFare: 100,
          grossTotalFare: 1500,
          totalFare: 1360,
          status: 'booked',
          bookedAt: nowIso,
          printedCount: 1,
        },
        {
          id: `bkg-demo-2-${compactDate}`,
          companyId,
          ticketNo: `${prefix}-DN-${compactDate}-D201`,
          scheduleId: dnTripId,
          tripNo: `${prefix}-DN-${compactDate}-01`,
          tripDate: todayDhaka,
          tripTime: '02:00 PM',
          vehicleRegNo: vDn.regNo,
          routeName: downRoute.name,
          direction: 'DOWN',
          counterId: downMaster.id,
          counterName: downMaster.name,
          counterCode: downMaster.code,
          counterColor: downMaster.seatColor,
          bookedByUserId: 'demo-seed',
          bookedByUserName: downMaster.name,
          passengerName: 'মাহমুদ হাসান (ডেমো যাত্রী)',
          passengerPhone: '01712-000002',
          boardingPoint: downMaster.name,
          destination: 'মাদারীপুর',
          seatNumbers: ['A3', 'A4'],
          totalSeats: 2,
          farePerSeat: 350,
          grossSeatFare: 700,
          commissionPercent: 10,
          commissionAmount: 70,
          seatFare: 630,
          cargoFare: 0,
          grossTotalFare: 700,
          totalFare: 630,
          status: 'booked',
          bookedAt: nowIso,
          printedCount: 0,
        }
      );
      changed = true;
    }

    // Ensure all 6 demo role slots exist for this company
    const ensureSlotUser = (
      predicate: (u: StoredUser) => boolean,
      fallbackLoginPrefix: string,
      createSpec: {
        name: string;
        role: UserRole;
        phone: string;
        counterId?: string;
        counterName?: string;
        counterCode?: string;
        counterColor?: string;
        counterType?: 'master_booking' | 'road_booking';
      }
    ) => {
      const companyUsers = this.data.users.filter((u) => u.companyId === companyId && u.status === 'active');
      if (companyUsers.some(predicate)) return;
      let candidateId = fallbackLoginPrefix;
      let suffix = 1;
      while (this.data.users.some((u) => u.loginId.toLowerCase() === candidateId.toLowerCase())) {
        suffix += 1;
        candidateId = `${fallbackLoginPrefix}-${suffix}`;
      }
      const salt = generateSalt();
      const newUser: StoredUser = {
        id: `usr-demo-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
        loginId: candidateId,
        name: createSpec.name,
        role: createSpec.role,
        companyId,
        companyName: demoCompany!.name,
        counterId: createSpec.counterId,
        counterName: createSpec.counterName,
        counterCode: createSpec.counterCode,
        counterColor: createSpec.counterColor,
        counterType: createSpec.counterType,
        phone: createSpec.phone,
        status: 'active',
        pinHash: hashPin('1234', salt),
        pinSalt: salt,
        createdAt: nowIso,
      };
      this.data.users.push(newUser);
      changed = true;
    };

    ensureSlotUser(
      (u) => normalizeUserRole(u.role, u.companyId, u.loginId) === 'manager_1',
      'demo-admin',
      {
        name: 'ডেমো এডমিনিস্ট্রেটর',
        role: 'manager_1',
        phone: cfg.ownerPhone || '01711-000000',
      }
    );

    ensureSlotUser(
      (u) => {
        if (normalizeUserRole(u.role, u.companyId, u.loginId) !== 'booking_point') return false;
        const cnt = this.data.counters.find((c) => c.id === u.counterId);
        return cnt?.tripDirection === 'UP';
      },
      'demo-up-counter',
      {
        name: upMaster.name,
        role: 'booking_point',
        phone: upMaster.phone,
        counterId: upMaster.id,
        counterName: upMaster.name,
        counterCode: upMaster.code,
        counterColor: upMaster.seatColor,
        counterType: upMaster.counterType,
      }
    );

    ensureSlotUser(
      (u) => {
        if (normalizeUserRole(u.role, u.companyId, u.loginId) !== 'booking_point') return false;
        const cnt = this.data.counters.find((c) => c.id === u.counterId);
        return cnt?.tripDirection === 'DOWN';
      },
      'demo-down-counter',
      {
        name: downMaster.name,
        role: 'booking_point',
        phone: downMaster.phone,
        counterId: downMaster.id,
        counterName: downMaster.name,
        counterCode: downMaster.code,
        counterColor: downMaster.seatColor,
        counterType: downMaster.counterType,
      }
    );

    ensureSlotUser(
      (u) => normalizeUserRole(u.role, u.companyId, u.loginId) === 'supervisor',
      'demo-op-1',
      {
        name: 'অপারেটিং আইডি-১ (সুপারভাইজার)',
        role: 'supervisor',
        phone: '01711-330001',
      }
    );

    ensureSlotUser(
      (u) => normalizeUserRole(u.role, u.companyId, u.loginId) === 'coordinator',
      'demo-op-2',
      {
        name: 'অপারেটিং আইডি-২ (সমন্বয়ক)',
        role: 'coordinator',
        phone: '01711-330002',
      }
    );

    ensureSlotUser(
      (u) => normalizeUserRole(u.role, u.companyId, u.loginId) === 'fuel_manager',
      'demo-fuel',
      {
        name: 'ডেমো ফুয়েল ম্যানেজার',
        role: 'fuel_manager',
        phone: '01711-550001',
      }
    );

    if (changed) {
      this.save();
    }

    return demoCompany;
  }

  public resolveDemoUserForSlot(companyId: string, slot: DemoLoginSlot): StoredUser | undefined {
    const companyUsers = this.data.users.filter((u) => u.companyId === companyId && u.status === 'active');
    if (slot === 'admin') {
      return (
        companyUsers.find((u) => u.loginId.startsWith('demo-admin')) ||
        companyUsers.find((u) => normalizeUserRole(u.role, u.companyId, u.loginId) === 'manager_1')
      );
    }
    if (slot === 'up_counter') {
      return (
        companyUsers.find((u) => {
          if (normalizeUserRole(u.role, u.companyId, u.loginId) !== 'booking_point') return false;
          const cnt = this.data.counters.find((c) => c.id === u.counterId);
          return cnt?.tripDirection === 'UP';
        }) ||
        companyUsers.find((u) => normalizeUserRole(u.role, u.companyId, u.loginId) === 'booking_point')
      );
    }
    if (slot === 'down_counter') {
      return (
        companyUsers.find((u) => {
          if (normalizeUserRole(u.role, u.companyId, u.loginId) !== 'booking_point') return false;
          const cnt = this.data.counters.find((c) => c.id === u.counterId);
          return cnt?.tripDirection === 'DOWN';
        }) ||
        companyUsers.find((u) => normalizeUserRole(u.role, u.companyId, u.loginId) === 'booking_point')
      );
    }
    if (slot === 'operating_1') {
      return (
        companyUsers.find((u) => normalizeUserRole(u.role, u.companyId, u.loginId) === 'supervisor') ||
        companyUsers.find((u) => normalizeUserRole(u.role, u.companyId, u.loginId) === 'md_1')
      );
    }
    if (slot === 'operating_2') {
      return (
        companyUsers.find((u) => normalizeUserRole(u.role, u.companyId, u.loginId) === 'coordinator') ||
        companyUsers.find((u) => normalizeUserRole(u.role, u.companyId, u.loginId) === 'checker')
      );
    }
    if (slot === 'fuel_manager') {
      return companyUsers.find((u) => normalizeUserRole(u.role, u.companyId, u.loginId) === 'fuel_manager');
    }
    return undefined;
  }

  public getDemoLoginButtons(companyId: string): DemoButtonInfo[] {
    const slots: Array<{
      slot: DemoLoginSlot;
      group: 'admin' | 'employee';
      label: string;
      subtitle: string;
      roleLabel: string;
    }> = [
      {
        slot: 'admin',
        group: 'admin',
        label: 'সিস্টেম এডমিনিস্ট্রেটর',
        subtitle: 'পূর্ণ নিয়ন্ত্রণ, ড্যাশবোর্ড, ওয়েবিল ও সেটিংস',
        roleLabel: 'এডমিন',
      },
      {
        slot: 'up_counter',
        group: 'employee',
        label: 'আপ বুকিং কাউন্টার',
        subtitle: 'আপ রুটের আসন বুকিং ও টিকিট প্রিন্ট',
        roleLabel: 'কাউন্টার (UP)',
      },
      {
        slot: 'down_counter',
        group: 'employee',
        label: 'ডাউন বুকিং কাউন্টার',
        subtitle: 'ডাউন রুটের আসন বুকিং ও টিকিট প্রিন্ট',
        roleLabel: 'কাউন্টার (DOWN)',
      },
      {
        slot: 'operating_1',
        group: 'employee',
        label: 'অপারেটিং আইডি-১',
        subtitle: 'সুপারভাইজার ও রোড বুকিং পরিচালনা',
        roleLabel: 'সুপারভাইজার',
      },
      {
        slot: 'operating_2',
        group: 'employee',
        label: 'অপারেটিং আইডি-২',
        subtitle: 'সমন্বয়ক, দৈনিক শিডিউল ও ট্রিপ লগ',
        roleLabel: 'সমন্বয়ক',
      },
      {
        slot: 'fuel_manager',
        group: 'employee',
        label: 'ফুয়েল ম্যানেজার',
        subtitle: 'ডিজেল লিটার, দর ও ফুয়েল হিসাব',
        roleLabel: 'ফুয়েল ম্যানেজার',
      },
    ];

    return slots.map((item) => {
      const matched = this.resolveDemoUserForSlot(companyId, item.slot);
      return {
        ...item,
        loginId: matched?.loginId || '',
        available: Boolean(matched),
      };
    });
  }

  public getSubscriptionInquiries(): SubscriptionInquiry[] {
    if (!Array.isArray(this.data.subscriptionInquiries)) {
      this.data.subscriptionInquiries = [];
    }
    return [...this.data.subscriptionInquiries].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
  }

  public createSubscriptionInquiry(payload: {
    visitorName: string;
    companyName: string;
    phone: string;
    whatsapp?: string;
    preferredPlan?: string;
    message?: string;
    sourceSlug?: string;
  }): SubscriptionInquiry {
    if (!Array.isArray(this.data.subscriptionInquiries)) {
      this.data.subscriptionInquiries = [];
    }
    const nowIso = new Date().toISOString();
    const inquiry: SubscriptionInquiry = {
      id: `inq-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      visitorName: payload.visitorName.trim().slice(0, 80),
      companyName: (payload.companyName || '').trim().slice(0, 120),
      phone: payload.phone.trim().slice(0, 30),
      whatsapp: (payload.whatsapp || '').trim().slice(0, 30) || undefined,
      preferredPlan: (payload.preferredPlan || 'মাসিক / বার্ষিক সাবস্ক্রিপশন').trim().slice(0, 80),
      message: (payload.message || '').trim().slice(0, 1000),
      sourceSlug: (payload.sourceSlug || '').trim().slice(0, 80) || undefined,
      status: 'new',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.data.subscriptionInquiries.unshift(inquiry);
    if (this.data.subscriptionInquiries.length > 500) {
      this.data.subscriptionInquiries = this.data.subscriptionInquiries.slice(0, 500);
    }
    this.save();
    return inquiry;
  }

  public updateSubscriptionInquiryStatus(
    id: string,
    status: SubscriptionInquiryStatus
  ): SubscriptionInquiry | null {
    if (!Array.isArray(this.data.subscriptionInquiries)) return null;
    const item = this.data.subscriptionInquiries.find((x) => x.id === id);
    if (!item) return null;
    item.status = status;
    item.updatedAt = new Date().toISOString();
    this.save();
    return { ...item };
  }

  public deleteSubscriptionInquiry(id: string): boolean {
    if (!Array.isArray(this.data.subscriptionInquiries)) return false;
    const idx = this.data.subscriptionInquiries.findIndex((x) => x.id === id);
    if (idx === -1) return false;
    this.data.subscriptionInquiries.splice(idx, 1);
    this.save();
    return true;
  }
}

export const db = new Database();
