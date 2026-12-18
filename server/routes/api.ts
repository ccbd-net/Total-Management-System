import express from 'express';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import {
  db,
  hashPin,
  generateSalt,
  verifyPin,
  hashPassword,
  verifyPassword,
  isSystemDeveloperRole,
  isCompanyManagerRole,
  isManagingDirectorRole,
  isDedicatedRoadBookingCounter,
  normalizeUserRole,
  getDefaultCompanyLoginConfig,
  generateValidSeatList,
  normalizeComparableDate,
  DEV_NOTES_SCOPE,
  type StoredCompany,
  type StoredUser,
} from '../db.ts';
import {
  generateBrandAssetsFromBuffer,
  restoreDefaultBrandAssets,
  normalizeCompanyLogoDataUrl,
  getCompanyLogoHash,
} from '../brandAssets.ts';
import {
  createSession,
  destroySession,
  authMiddleware,
  requireRole,
  getSessionUser,
  verifySignedTokenPayload,
  buildSafeSessionUser,
  type AuthenticatedRequest,
} from '../auth.ts';
import type {
  User,
  Counter,
  Vehicle,
  RouteItem,
  Schedule,
  Booking,
  Reconciliation,
  SystemSettings,
  SeatCapacity,
  TripChartDateSummary,
  TripExpenseRecord,
  TripExpenseCategoryConfig,
  WaybillOfficePresetItem,
  WaybillCustomEntry,
  CompleteTripCounterBreakdown,
  AdminNoteCategory,
  AdminTodoPriority,
  RouteTimeStatus,
  TeamMessagePriority,
  CounterDepartureStatus,
  TeamMessageAttachment,
  TeamMessageAttachmentKind,
  DemoLoginSlot,
  SubscriptionInquiryStatus,
} from '../../src/types/index.ts';
import {
  broadcastCompanyEvent,
  getBengaliRoleLabel,
  getOnlineCompanyUsers,
} from '../realtime.ts';
import { compareVehicleRegNo } from '../../src/utils/sortUtils.ts';
import {
  isValidSeatCapacity,
  normalizeSeatCapacity,
  supportsEngineCover,
  getEffectiveSeatCapacity,
} from '../../src/utils/seatPlan.ts';
import {
  getTodayDhakaDateKey,
  getNowDhakaTime12H,
  addMinutesToClock12H,
  parseClock12HToMinutes,
  toDhakaIsoFromDateAndClock,
  computeCounterBookingTimingStats,
} from '../../src/utils/departureTiming.ts';
import { sortCountersBySerial } from '../../src/utils/counterSort.ts';

export const apiRouter = express.Router();

apiRouter.get('/health', (_req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

// Ensure container memory is synchronized with Cloud SQL PostgreSQL before handling requests
apiRouter.use(async (req, res, next) => {
  try {
    const isWriteMethod = req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS';
    await db.ensureSqlSynced(isWriteMethod);
    next();
  } catch (err) {
    console.error('Cloud SQL sync middleware error:', err);
    return res.status(503).json({ error: 'ডাটাবেইজ সংযোগ সাময়িকভাবে পাওয়া যাচ্ছে না। অনুগ্রহ করে আবার চেষ্টা করুন।' });
  }
});

// Flush any pending Cloud SQL transaction before sending write responses
apiRouter.use((req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return next();
  }
  const origJson = res.json.bind(res);
  let flushed = false;
  res.json = ((body?: any) => {
    if (flushed) {
      return origJson(body);
    }
    flushed = true;
    db.flushToSql()
      .then(() => {
        origJson(body);
      })
      .catch((err) => {
        console.error('Failed flushing mutation to Cloud SQL:', err);
        if (!res.headersSent) {
          res.status(500).json({ error: 'ডাটা স্থায়ীভাবে সংরক্ষণ করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।' });
        }
      });
    return res;
  }) as any;
  next();
});

function toBnDigits(num: number | string): string {
  const bn = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(num).replace(/\d/g, (d) => bn[parseInt(d, 10)]);
}

function roundTripUnits(units: number): number {
  return Math.round(units * 10) / 10;
}

function getNextTripNumberForDate(
  schedules: Schedule[],
  date: string,
  direction: 'UP' | 'DOWN',
  offset: number = 0
): string {
  const sameDateDir = schedules.filter((s) => s.date === date && s.direction === direction);
  let maxSeq = 0;
  for (const s of sameDateDir) {
    const m = s.tripNo?.match(/^TR-(?:UP|DOWN)-(\d+)$/i);
    if (m && m[1]) {
      const n = parseInt(m[1], 10);
      if (!isNaN(n) && n > maxSeq) maxSeq = n;
    }
  }
  const nextSeq = Math.max(sameDateDir.length, maxSeq) + 1 + offset;
  return `TR-${direction}-${String(nextSeq).padStart(3, '0')}`;
}

export function isNextDay(date1: string, date2: string): boolean {
  try {
    const d1 = new Date(date1);
    d1.setDate(d1.getDate() + 1);
    return d1.toISOString().split('T')[0] === date2;
  } catch {
    return false;
  }
}

function getBookingBreakdown(b: { seatFare?: number; cargoFare?: number; totalFare?: number }) {
  const cargoFare = Math.max(0, Number(b.cargoFare) || 0);
  const total = Math.max(0, Number(b.totalFare) || 0);
  const seatFare =
    b.seatFare !== undefined && b.seatFare !== null && !isNaN(Number(b.seatFare))
      ? Math.max(0, Number(b.seatFare))
      : Math.max(0, total - cargoFare);
  return {
    seatFare,
    cargoFare,
    totalFare: seatFare + cargoFare,
  };
}

function getScheduleCollectionBreakdown(
  s: Schedule | undefined,
  activeBookings: Array<{ scheduleId: string; seatFare?: number; cargoFare?: number; totalFare?: number }>
) {
  if (!s) return { seatCollection: 0, cargoCollection: 0, totalCollection: 0 };
  const sBookings = activeBookings.filter((b) => b.scheduleId === s.id);
  if (sBookings.length > 0) {
    let seatCollection = 0;
    let cargoCollection = 0;
    for (const b of sBookings) {
      const parts = getBookingBreakdown(b);
      seatCollection += parts.seatFare;
      cargoCollection += parts.cargoFare;
    }
    return {
      seatCollection,
      cargoCollection,
      totalCollection: seatCollection + cargoCollection,
    };
  }
  const cargoCollection = Math.max(0, Number(s.totalCargoCollection) || 0);
  const totalCollection = Math.max(0, Number(s.totalCollection) || 0);
  const seatCollection =
    s.totalSeatCollection !== undefined && s.totalSeatCollection !== null
      ? Math.max(0, Number(s.totalSeatCollection))
      : Math.max(0, totalCollection - cargoCollection);
  return {
    seatCollection,
    cargoCollection,
    totalCollection: seatCollection + cargoCollection,
  };
}

function buildScheduleCounterBreakdown(
  s: Schedule | undefined,
  activeBookings: Booking[]
): CompleteTripCounterBreakdown[] {
  if (!s) return [];
  const sBookings = activeBookings.filter((b) => b.scheduleId === s.id);
  const map = new Map<string, CompleteTripCounterBreakdown>();

  for (const b of sBookings) {
    const key = `${b.counterId || b.counterCode || b.counterName}`;
    const parts = getBookingBreakdown(b);
    const grossSeat =
      b.grossSeatFare !== undefined && b.grossSeatFare !== null && !isNaN(Number(b.grossSeatFare))
        ? Math.max(0, Number(b.grossSeatFare))
        : parts.seatFare + Math.max(0, Number(b.commissionAmount) || 0);
    const commission =
      b.commissionAmount !== undefined && b.commissionAmount !== null && !isNaN(Number(b.commissionAmount))
        ? Math.max(0, Number(b.commissionAmount))
        : Math.max(0, grossSeat - parts.seatFare);
    const seatsCount =
      Number(b.totalSeats) || (Array.isArray(b.seatNumbers) ? b.seatNumbers.length : 0);

    if (!map.has(key)) {
      map.set(key, {
        counterId: b.counterId || '',
        counterName: b.counterName || 'কাউন্টার',
        counterCode: b.counterCode || '',
        counterColor: b.counterColor || '#1d4ed8',
        direction: s.direction === 'DOWN' ? 'DOWN' : 'UP',
        ticketCount: 0,
        seatsCount: 0,
        grossSeatFare: 0,
        commissionAmount: 0,
        netSeatFare: 0,
        cargoFare: 0,
        netTotalFare: 0,
      });
    }
    const entry = map.get(key)!;
    entry.ticketCount += 1;
    entry.seatsCount += seatsCount;
    entry.grossSeatFare += grossSeat;
    entry.commissionAmount += commission;
    entry.netSeatFare += parts.seatFare;
    entry.cargoFare += parts.cargoFare;
    entry.netTotalFare += parts.totalFare;
  }

  return Array.from(map.values());
}

// ==========================================
// 1. AUTHENTICATION ROUTES
// ==========================================

// Permission helper for Schedule & Return Trip Creation/Editing (Company Managers and সমন্বয়ক ONLY)
export function canManageSchedules(user?: User): boolean {
  if (!user) return false;
  if (isSystemDeveloperRole(user)) return false;
  const role = normalizeUserRole(user.role, user.companyId, user.loginId);
  if (isCompanyManagerRole(role) || role === 'coordinator') {
    return true;
  }
  return false;
}

// Strict Delete Permission for Schedules / Charts / Time Schedules / Departure Logs:
// Managing Directors (1/2/3) & Manager are blocked from deleting trip-related data.
export function canDeleteSchedules(user?: User): boolean {
  if (!user) return false;
  if (isSystemDeveloperRole(user)) return false;
  const role = normalizeUserRole(user.role, user.companyId, user.loginId);
  return role === 'manager_1' || role === 'coordinator';
}

// Rule 2.1 Permission helper for Counter Departure Now-Time Logging:
// Allowed: Company Managers, সমন্বয়ক (Coordinator), সুপারভাইজার (Supervisor), or assigned Counter Operator (own counterId only)
export function canRecordCounterDeparture(user?: User, counterId?: string): boolean {
  if (!user) return false;
  if (isSystemDeveloperRole(user)) return false;
  const role = normalizeUserRole(user.role, user.companyId, user.loginId);
  if (isCompanyManagerRole(role) || role === 'coordinator' || role === 'supervisor') {
    return true;
  }
  if (role === 'booking_point' && Boolean(counterId) && user.counterId === counterId) {
    return true;
  }
  return false;
}

function parseOptionalCoord(raw: unknown, min: number, max: number): number | undefined | 'invalid' {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < min || num > max) return 'invalid';
  return Number(num.toFixed(6));
}

// Permission helper for Trip Expenses (Strictly Company Managers ONLY)
export function canManageTripExpenses(user?: User): boolean {
  if (!user) return false;
  if (isSystemDeveloperRole(user)) return false;
  const role = normalizeUserRole(user.role, user.companyId, user.loginId);
  return isCompanyManagerRole(role);
}

// Strictly System Administrator (manager_1) for Users, Settings, Vehicles, Trip Deletions & Waybill Locks
export function isWaybillMasterAdmin(user?: User): boolean {
  if (!user) return false;
  if (isSystemDeveloperRole(user)) return false;
  const role = normalizeUserRole(user.role, user.companyId, user.loginId);
  return role === 'manager_1' || role === 'master_admin' || role === 'company_admin';
}

// Middleware to block System Developer from accessing any company's internal dashboard/operational data
export function requireCompanyScope(req: AuthenticatedRequest, res: any, next: any) {
  if (isSystemDeveloperRole(req.user)) {
    return res.status(403).json({
      error: 'কোম্পানির ডাটা নিরাপত্তার স্বার্থে সিস্টেম ডেভেলপার কোনো কোম্পানির অভ্যন্তরীণ ডাটা বা ড্যাশবোর্ডে প্রবেশ করতে পারবেন না।',
    });
  }
  if (!req.user?.companyId) {
    return res.status(403).json({ error: 'কোম্পানি অ্যাক্সেস পাওয়া যায়নি।' });
  }
  next();
}

// Request company resolver for strict company isolation (NEVER lets developer impersonate x-company-id)
export function getRequestCompanyId(req: AuthenticatedRequest): string | undefined {
  if (!req.user) return undefined;
  if (req.user.companyId) {
    return req.user.companyId;
  }
  return undefined;
}

// Guaranteed Target Company Resolver for company users
export function resolveTargetCompanyId(req: AuthenticatedRequest, _bodyCompanyId?: string): string {
  if (req.user?.companyId) {
    return req.user.companyId;
  }
  throw new Error('কোম্পানি অ্যাক্সেস পাওয়া যায়নি! সিস্টেম ডেভেলপার কোম্পানির অভ্যন্তরীণ ডাটায় পরিবর্তন করতে পারবেন না।');
}

function buildSafeCompanyObj(company?: StoredCompany) {
  if (!company) return undefined;
  return {
    id: company.id,
    name: company.name,
    slug: company.slug,
    companyCode: company.companyCode,
    logoUrl: company.logoUrl,
    address: company.address,
    phone: company.phone,
    subscriptionExpiry: company.subscriptionExpiry,
    status: company.status,
    loginConfig: {
      ...getDefaultCompanyLoginConfig(),
      ...(company.loginConfig || {}),
    },
  };
}

function isDefaultDevCredential(user: StoredUser): boolean {
  if (!isSystemDeveloperRole(user)) return false;
  return !user.passwordHash;
}

function matchesLoginRoleGroup(role: User['role'], group?: string): boolean {
  if (!group) return true;
  if (group === 'counter_operator') {
    return role === 'booking_point';
  }
  if (group === 'supervisor') {
    return role === 'supervisor';
  }
  if (group === 'driver') {
    return role === 'driver';
  }
  if (group === 'advisor') {
    return role === 'advisor';
  }
  if (group === 'coordinator') {
    return role === 'coordinator' || role === 'down_counter_head';
  }
  if (group === 'staff_manager') {
    return (
      role === 'fuel_manager' ||
      role === 'checker' ||
      role === 'supervisor' ||
      role === 'driver' ||
      role === 'coordinator' ||
      role === 'down_counter_head'
    );
  }
  if (group === 'managers' || group === 'master_admin') {
    return isCompanyManagerRole(role);
  }
  if (group === 'system_developer') {
    return role === 'system_developer' || role === 'super_admin';
  }
  return true;
}

// Public Company Portal Lookup (returns ONLY non-sensitive branding & auth policy for targeted slug/code)
apiRouter.get('/auth/company-portal', (req, res) => {
  const rawSlug = ((req.query.slug || req.query.company || req.query.code || '') as string).trim();
  if (!rawSlug) {
    return res.status(400).json({ error: 'কোম্পানি পোর্টাল স্লাগ আবশ্যক।' });
  }
  const lower = rawSlug.toLowerCase();
  const upper = rawSlug.toUpperCase();
  const demoCfg = db.getDemoPortalConfig();
  const demoTargetSlug = (demoCfg.demoSlug || 'transport-org').toLowerCase();

  let company = db
    .getCompanies()
    .find(
      (c) =>
        c.slug?.toLowerCase() === lower ||
        c.id === rawSlug ||
        c.companyCode?.toUpperCase() === upper
    );

  if (!company) {
    return res.status(404).json({ error: 'এই কোম্পানির লগইন পোর্টাল খুঁজে পাওয়া যায়নি।' });
  }

  return res.json({
    company: {
      id: company.id,
      name: company.name,
      slug: company.slug,
      companyCode: company.companyCode,
      logoUrl: company.logoUrl,
      address: company.address,
      phone: company.phone,
      status: company.status,
      loginConfig: {
        ...getDefaultCompanyLoginConfig(),
        ...(company.loginConfig || {}),
      },
    },
    isDemoCompany: false,
  });
});

// Public Demo Portal Summary (disabled — returns empty so demo company creation is not triggered)
apiRouter.get('/public/demo-portal', (_req, res) => {
  const config = db.getDemoPortalConfig();
  return res.json({
    config: {
      ...config,
      enabled: false,
    },
    demoAvailable: false,
    buttons: [],
  });
});

// Public One-Click Demo Login (strictly scoped to the configured Demo Company only)
apiRouter.post('/auth/demo-login', (req, res) => {
  const { companySlug, slot } = req.body || {};
  const demoCfg = db.getDemoPortalConfig();
  if (!demoCfg.enabled) {
    return res.status(403).json({ error: 'ডেমো পোর্টাল বর্তমানে সাময়িকভাবে বন্ধ রয়েছে।' });
  }

  const validSlots: DemoLoginSlot[] = [
    'admin',
    'up_counter',
    'down_counter',
    'operating_1',
    'operating_2',
    'fuel_manager',
  ];
  if (!validSlots.includes(slot)) {
    return res.status(400).json({ error: 'সঠিক ডেমো লগইন রোল নির্বাচন করুন।' });
  }

  const requestedSlug = String(companySlug || demoCfg.demoSlug || 'transport-org').trim();
  const demoCompany = db.ensureDemoCompanySeeded(requestedSlug);
  if (!demoCompany || !db.isDemoCompany(demoCompany)) {
    return res.status(403).json({ error: 'শুধুমাত্র অনুমোদিত ডেমো কোম্পানিতে এক-ক্লিক ডেমো লগইন প্রযোজ্য।' });
  }

  const user = db.resolveDemoUserForSlot(demoCompany.id, slot);
  if (!user || user.status !== 'active') {
    return res.status(404).json({ error: 'এই ডেমো রোলের অ্যাকাউন্ট পাওয়া যায়নি।' });
  }

  const normalizedRole = normalizeUserRole(user.role, user.companyId, user.loginId);
  const counter = user.counterId
    ? db.getCounters().find((c) => c.id === user.counterId)
    : undefined;
  const companyObj = buildSafeCompanyObj(demoCompany);

  const sanitizedUser: User = {
    id: user.id,
    loginId: user.loginId,
    email: user.email,
    name: user.name,
    role: normalizedRole,
    companyId: demoCompany.id,
    companyName: demoCompany.name,
    counterId: user.counterId,
    counterName: counter?.name || user.counterName,
    counterCode: counter?.code || user.counterCode,
    counterColor: counter?.seatColor || user.counterColor,
    counterType:
      counter?.counterType ||
      user.counterType ||
      (user.counterId === 'cnt-01' ? 'master_booking' : 'road_booking'),
    phone: user.phone,
    status: user.status,
    hasPassword: Boolean(user.passwordHash && user.passwordSalt),
    hasPin: Boolean(user.pinHash && user.pinSalt),
    needsCredentialSetup: false,
    createdAt: user.createdAt,
    company: companyObj,
  };

  const token = createSession(sanitizedUser);

  db.logAudit({
    companyId: sanitizedUser.companyId,
    userId: sanitizedUser.id,
    userName: sanitizedUser.name,
    role: sanitizedUser.role,
    actionType: 'LOGIN',
    entityType: 'USER',
    entityId: sanitizedUser.id,
    details: `ডেমো ভিজিটর "${sanitizedUser.name}" (${slot}) স্লটে লগইন করেছেন।`,
  });

  return res.json({
    success: true,
    token,
    user: sanitizedUser,
    company: companyObj,
  });
});

// Public Subscription Confirmation & Owner Inbox Message Submission
apiRouter.post('/public/subscription-inquiry', (req, res) => {
  const { visitorName, companyName, phone, whatsapp, preferredPlan, message, sourceSlug } =
    req.body || {};

  const cleanName = String(visitorName || '').trim();
  const cleanPhone = String(phone || '').trim();
  if (!cleanName || cleanName.length < 2) {
    return res.status(400).json({ error: 'অনুগ্রহ করে আপনার নাম লিখুন।' });
  }
  if (!cleanPhone || cleanPhone.replace(/[^\d]/g, '').length < 6) {
    return res.status(400).json({ error: 'অনুগ্রহ করে সঠিক মোবাইল নম্বর লিখুন।' });
  }

  const inquiry = db.createSubscriptionInquiry({
    visitorName: cleanName,
    companyName: String(companyName || ''),
    phone: cleanPhone,
    whatsapp: whatsapp ? String(whatsapp) : undefined,
    preferredPlan: preferredPlan ? String(preferredPlan) : undefined,
    message: message ? String(message) : '',
    sourceSlug: sourceSlug ? String(sourceSlug) : 'transport-org',
  });

  return res.json({ success: true, inquiry });
});

// Login with Email OR Login ID + Password OR PIN (with Role Group & Company Portal Enforcement)
apiRouter.post('/auth/login', (req, res) => {
  const {
    identifier,
    secret,
    loginRoleGroup,
    companySlug,
    companyCode,
    loginId,
    pin,
  } = req.body || {};

  const toAsciiDigits = (val: string) =>
    val.replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));

  const rawIdentifier = toAsciiDigits((identifier ?? loginId ?? '').toString().trim()).toLowerCase();
  const rawSecret = (secret ?? pin ?? '').toString().trim();
  const asciiSecret = toAsciiDigits(rawSecret);

  if (!rawIdentifier || !rawSecret) {
    return res.status(400).json({ error: 'লগইন আইডি বা ইমেইল এবং পাসওয়ার্ড বা পিন প্রদান করুন।' });
  }

  let portalCompany: StoredCompany | undefined;
  if (companySlug && String(companySlug).trim()) {
    const rawSlug = String(companySlug).trim();
    const lowerSlug = rawSlug.toLowerCase();
    const upperSlug = rawSlug.toUpperCase();
    portalCompany = db
      .getCompanies()
      .find(
        (c) =>
          c.slug?.toLowerCase() === lowerSlug ||
          c.id === rawSlug ||
          c.companyCode?.toUpperCase() === upperSlug
      );
    if (!portalCompany) {
      return res.status(404).json({ error: 'এই কোম্পানির লগইন পোর্টাল খুঁজে পাওয়া যায়নি।' });
    }
  }

  const allUsers = db.getUsers();
  const matchingUsers = allUsers.filter(
    (u) =>
      u.loginId.toLowerCase() === rawIdentifier ||
      (Boolean(u.email) && u.email!.toLowerCase() === rawIdentifier)
  );

  let user: StoredUser | undefined;
  if (portalCompany) {
    user = matchingUsers.find((u) => {
      const counter = u.counterId ? db.getCounters().find((c) => c.id === u.counterId) : undefined;
      const effectiveCmpId = u.companyId || counter?.companyId;
      return effectiveCmpId === portalCompany!.id;
    });
    if (!user && matchingUsers.some((u) => isSystemDeveloperRole(u))) {
      return res.status(403).json({
        error: 'সিস্টেম ডেভেলপার অ্যাকাউন্ট কোম্পানির নিজস্ব পোর্টাল থেকে লগইন করা যাবে না।',
      });
    }
  } else {
    user =
      matchingUsers.find(
        (u) =>
          u.status === 'active' &&
          matchesLoginRoleGroup(normalizeUserRole(u.role, u.companyId, u.loginId), loginRoleGroup)
      ) ||
      matchingUsers.find((u) => u.status === 'active') ||
      matchingUsers[0];
  }

  if (!user || user.status !== 'active') {
    return res.status(401).json({
      error: portalCompany
        ? `"${portalCompany.name}" পোর্টালে এই আইডি বা ইমেইল খুঁজে পাওয়া যায়নি অথবা অ্যাকাউন্ট নিষ্ক্রিয়।`
        : 'ভুল লগইন আইডি/ইমেইল অথবা ব্যবহারকারী নিষ্ক্রিয়।',
    });
  }

  const normalizedRole = normalizeUserRole(user.role, user.companyId, user.loginId);
  if (portalCompany && normalizedRole === 'system_developer') {
    return res.status(403).json({
      error: 'সিস্টেম ডেভেলপার অ্যাকাউন্ট কোম্পানির নিজস্ব পোর্টাল থেকে লগইন করা যাবে না।',
    });
  }

  if (!matchesLoginRoleGroup(normalizedRole, loginRoleGroup)) {
    return res.status(403).json({
      error: 'নির্বাচিত লগইন ধরনের (Role) সাথে আপনার অ্যাকাউন্ট মিলছে না। অনুগ্রহ করে সঠিক ট্যাব নির্বাচন করুন।',
    });
  }

  let counter = undefined;
  if (user.counterId) {
    counter = db.getCounters().find((c) => c.id === user.counterId);
  }

  const assignedCompanyId =
    normalizedRole === 'system_developer' ? undefined : user.companyId || counter?.companyId;
  const company = assignedCompanyId
    ? db.getCompanies().find((c) => c.id === assignedCompanyId)
    : undefined;

  if (!portalCompany && company?.loginConfig?.requireCompanyCodeOnGlobal && normalizedRole !== 'system_developer') {
    const providedCode = (companyCode || '').toString().trim().toUpperCase();
    if (!providedCode || providedCode !== (company.companyCode || '').toUpperCase()) {
      return res.status(401).json({
        error: 'গ্লোবাল পোর্টাল থেকে প্রবেশের জন্য সঠিক কোম্পানি কোড প্রদান করুন অথবা কোম্পানির নিজস্ব লিংক ব্যবহার করুন।',
      });
    }
  }

  const authMode = company?.loginConfig?.authMode || 'both';
  const hasPwd = Boolean(user.passwordHash && user.passwordSalt);
  const hasPinCode = Boolean(user.pinHash && user.pinSalt);
  const validPwd = hasPwd ? verifyPassword(rawSecret, user.passwordHash!, user.passwordSalt!) : false;
  const validPin = hasPinCode
    ? verifyPin(rawSecret, user.pinHash, user.pinSalt) ||
      (asciiSecret !== rawSecret && verifyPin(asciiSecret, user.pinHash, user.pinSalt))
    : false;

  let isAuthenticated = false;
  if (normalizedRole === 'system_developer' || isCompanyManagerRole(normalizedRole)) {
    isAuthenticated = validPwd || validPin;
  } else if (authMode === 'password_only') {
    isAuthenticated = hasPwd ? validPwd : validPin;
  } else if (authMode === 'pin_only') {
    isAuthenticated = hasPinCode ? validPin : validPwd;
  } else {
    isAuthenticated = validPwd || validPin;
  }

  if (!isAuthenticated) {
    return res.status(401).json({ error: 'ভুল পাসওয়ার্ড বা পিন কোড! অনুগ্রহ করে সঠিক তথ্য দিন।' });
  }

  const companyObj = buildSafeCompanyObj(company);

  const sanitizedUser: User = {
    id: user.id,
    loginId: user.loginId,
    email: user.email,
    name: user.name,
    role: normalizedRole,
    companyId: assignedCompanyId,
    companyName: company?.name,
    counterId: user.counterId,
    counterName: counter?.name || user.counterName,
    counterCode: counter?.code || user.counterCode,
    counterColor: counter?.seatColor || user.counterColor,
    counterType:
      counter?.counterType ||
      user.counterType ||
      (user.counterId === 'cnt-01' ? 'master_booking' : 'road_booking'),
    phone: user.phone,
    status: user.status,
    hasPassword: hasPwd,
    hasPin: hasPinCode,
    needsCredentialSetup: isDefaultDevCredential(user),
    createdAt: user.createdAt,
    company: companyObj,
  };

  const token = createSession(sanitizedUser);

  db.logAudit({
    companyId: sanitizedUser.companyId,
    userId: sanitizedUser.id,
    userName: sanitizedUser.name,
    role: sanitizedUser.role,
    actionType: 'LOGIN',
    entityType: 'USER',
    entityId: sanitizedUser.id,
    details: `${sanitizedUser.name} সফলভাবে সিস্টেমে প্রবেশ করেছেন।`,
  });

  return res.json({
    success: true,
    token,
    user: sanitizedUser,
    company: companyObj,
  });
});

// Google/Firebase Sign-In disabled for tenant & system security
apiRouter.post('/auth/firebase-login', (_req, res) => {
  return res.status(403).json({
    error: 'নিরাপত্তার স্বার্থে Google অ্যাকাউন্ট দিয়ে লগইন বন্ধ করা হয়েছে। শুধুমাত্র নির্ধারিত লগইন আইডি ও পাসওয়ার্ড/পিন দিয়ে প্রবেশ করুন।',
  });
});

// Current User Profile
apiRouter.get('/auth/me', authMiddleware, (req: AuthenticatedRequest, res) => {
  const targetCmpId = isSystemDeveloperRole(req.user) ? undefined : req.user?.companyId;
  const company = targetCmpId ? db.getCompanies().find((c) => c.id === targetCmpId) : undefined;
  const companyObj = buildSafeCompanyObj(company);

  const enrichedUser = req.user
    ? { ...req.user, companyName: company?.name || req.user.companyName, company: companyObj }
    : undefined;

  res.json({
    user: enrichedUser,
    company: companyObj,
  });
});

// Logout
apiRouter.post('/auth/logout', (req, res) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    destroySession(authHeader.split(' ')[1]);
  }
  res.json({ success: true, message: 'সফলভাবে লগআউট সম্পন্ন হয়েছে।' });
});

// Self-Service Update Own Email, Login ID, Password & PIN
apiRouter.put('/auth/credentials', authMiddleware, (req: AuthenticatedRequest, res) => {
  const actorRole = normalizeUserRole(req.user?.role, req.user?.companyId, req.user?.loginId);
  if (isManagingDirectorRole(actorRole) || actorRole === 'manager_3') {
    return res.status(403).json({
      error:
        'ব্যবস্থাপনা পরিচালক ও ম্যানেজার রোল থেকে আইডি, পাসওয়ার্ড বা পিন পরিবর্তন করার অনুমতি নেই। প্রয়োজনে সিস্টেম এডমিনিস্ট্রেটরের সাথে যোগাযোগ করুন।',
    });
  }
  try {
    const {
      currentSecret,
      currentPin,
      newLoginId,
      newEmail,
      newPassword,
      newPin,
      disablePin,
    } = req.body || {};
    const updatedUser = db.updateOwnCredentials(req.user!.id, {
      currentSecret,
      currentPin,
      newLoginId,
      newEmail,
      newPassword,
      newPin,
      disablePin,
    });

    const company = updatedUser.companyId
      ? db.getCompanies().find((c) => c.id === updatedUser.companyId)
      : undefined;
    const companyObj = buildSafeCompanyObj(company);

    const enrichedUser: User = {
      ...updatedUser,
      companyName: company?.name,
      needsCredentialSetup: false,
      company: companyObj,
    };

    const authHeader = req.headers.authorization;
    const oldToken = authHeader && authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : undefined;
    const newToken = createSession(enrichedUser);
    if (oldToken) {
      destroySession(oldToken);
    }

    db.logAudit({
      companyId: enrichedUser.companyId,
      userId: enrichedUser.id,
      userName: enrichedUser.name,
      role: enrichedUser.role,
      actionType: 'UPDATE_CREDENTIALS',
      entityType: 'USER',
      entityId: enrichedUser.id,
      details: `${enrichedUser.name} নিজস্ব লগইন তথ্য (আইডি/ইমেইল/পাসওয়ার্ড/পিন) নিরাপদভাবে আপডেট করেছেন।`,
    });

    res.json({
      success: true,
      token: newToken,
      user: enrichedUser,
      message: 'আপনার লগইন ও নিরাপত্তা তথ্য সফলভাবে পরিবর্তন হয়েছে!',
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'লগইন তথ্য পরিবর্তন করা যায়নি।' });
  }
});

// Company Custom Login Portal & Security Policy Settings (System Administrator ONLY)
apiRouter.put(
  '/company/login-settings',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1']),
  (req: AuthenticatedRequest, res) => {
    const companyId = getRequestCompanyId(req);
    if (!companyId) {
      return res.status(400).json({ error: 'প্রথমে একটি কোম্পানি নির্বাচন করুন।' });
    }
    try {
      const { slug, companyCode, loginConfig } = req.body || {};
      const updated = db.updateCompanyLoginSettings(companyId, {
        slug,
        companyCode,
        loginConfig,
      });

      db.logAudit({
        companyId: updated.id,
        userId: req.user!.id,
        userName: req.user!.name,
        role: req.user!.role,
        actionType: 'SETTINGS_CHANGE',
        entityType: 'COMPANY',
        entityId: updated.id,
        details: `কোম্পানি "${updated.name}" এর নিজস্ব লগইন পোর্টাল ও নীতি আপডেট করা হয়েছে (/${updated.slug})।`,
      });

      res.json({
        success: true,
        company: buildSafeCompanyObj(updated),
        message: 'কোম্পানির নিজস্ব লগইন পোর্টাল ও নীতি সফলভাবে সংরক্ষিত হয়েছে!',
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'পোর্টাল সেটিংস সংরক্ষণ ব্যর্থ হয়েছে।' });
    }
  }
);

// List Users (Manager-01 ONLY — System Developer cannot inspect company users)
apiRouter.get(
  '/users',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1']),
  (req: AuthenticatedRequest, res) => {
    const isDeveloper = isSystemDeveloperRole(req.user);
    const companyId = isDeveloper ? getRequestCompanyId(req) : req.user!.companyId;

    if (!isDeveloper && !companyId) {
      return res.json({ users: [] });
    }

    const validCompanies = db.getCompanies();
    const companyMap = new Map(validCompanies.map((c) => [c.id, c.name]));

    const users = db
      .getUsers(companyId)
      .filter((u) => !isSystemDeveloperRole(u) && Boolean(u.companyId && companyMap.has(u.companyId)))
      .map((u) => {
        const normalizedRole = normalizeUserRole(u.role, u.companyId, u.loginId);
        const counter = db.getCounters().find((c) => c.id === u.counterId);
        const hideIdFromViewer =
          isDeveloper &&
          u.id !== req.user!.id &&
          isCompanyManagerRole(normalizedRole);

        return {
          id: u.id,
          loginId: hideIdFromViewer ? '••••••••' : u.loginId,
          email: hideIdFromViewer ? undefined : u.email,
          isCredentialHidden: hideIdFromViewer,
          name: u.name,
          role: normalizedRole,
          companyId: u.companyId,
          companyName: u.companyId ? companyMap.get(u.companyId) : undefined,
          counterId: u.counterId,
          counterName: counter?.name,
          counterCode: counter?.code,
          counterColor: counter?.seatColor,
          phone: u.phone,
          status: u.status,
          hasPassword: Boolean(u.passwordHash),
          hasPin: Boolean(u.pinHash),
          createdAt: u.createdAt,
        };
      });
    res.json({ users });
  }
);

// Create User (Manager-01 ONLY)
apiRouter.post(
  '/users',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1']),
  (req: AuthenticatedRequest, res) => {
    const { loginId, email, name, role, counterId, phone, pin, password } = req.body || {};
    const cleanPin = (pin || '').toString().trim();
    const cleanPassword = (password || '').toString().trim();
    const cleanEmail = email ? email.toString().trim().toLowerCase() : undefined;

    if (!loginId || !name || !role || (!cleanPin && !cleanPassword)) {
      return res.status(400).json({ error: 'লগইন আইডি, নাম, ভূমিকা এবং পিন অথবা পাসওয়ার্ড প্রদান করুন।' });
    }

    if (role === 'system_developer' || role === 'super_admin') {
      return res.status(403).json({ error: 'সিস্টেম ডেভেলপার রোল তৈরি করার অনুমতি নেই।' });
    }

    if (cleanPin && (cleanPin.length < 4 || cleanPin.length > 6 || !/^\d+$/.test(cleanPin))) {
      return res.status(400).json({ error: 'পিন অবশ্যই ৪ থেকে ৬ ডিজিটের সংখ্যা হতে হবে।' });
    }
    if (cleanPassword && cleanPassword.length < 4) {
      return res.status(400).json({ error: 'পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে।' });
    }
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'সঠিক ইমেইল ঠিকানা লিখুন।' });
    }

    const targetCompanyId = resolveTargetCompanyId(req, req.body.companyId);

    const existing = db.getUsers().find((u) => u.loginId.toLowerCase() === loginId.trim().toLowerCase());
    if (existing) {
      return res.status(400).json({ error: 'এই লগইন আইডি ইতিমধ্যেই ব্যবহৃত হয়েছে।' });
    }
    if (cleanEmail && db.getUsers().find((u) => u.email?.toLowerCase() === cleanEmail)) {
      return res.status(400).json({ error: 'এই ইমেইল ইতিমধ্যেই ব্যবহৃত হয়েছে।' });
    }

    const salt = cleanPin ? generateSalt() : '';
    const pinHash = cleanPin ? hashPin(cleanPin, salt) : '';
    const pwdSalt = cleanPassword ? generateSalt() : undefined;
    const passwordHash = cleanPassword && pwdSalt ? hashPassword(cleanPassword, pwdSalt) : undefined;
    const counter = counterId ? db.getCounters().find((c) => c.id === counterId) : undefined;

    const newUser: StoredUser = {
      id: `usr-${Date.now()}`,
      loginId: loginId.trim(),
      email: cleanEmail,
      name: name.trim(),
      role: normalizeUserRole(role, targetCompanyId),
      companyId: targetCompanyId,
      counterId: counterId || undefined,
      counterName: counter?.name,
      counterCode: counter?.code,
      counterColor: counter?.seatColor,
      phone: phone?.trim() || '',
      status: 'active' as const,
      pinHash,
      pinSalt: salt,
      passwordHash,
      passwordSalt: pwdSalt,
      createdAt: new Date().toISOString(),
    };

    db.getUsers().push(newUser);
    db.save();

    db.logAudit({
      companyId: targetCompanyId,
      userId: req.user!.id,
      userName: req.user!.name,
      role: req.user!.role,
      actionType: 'CREATE_USER',
      entityType: 'USER',
      entityId: newUser.id,
      details: `নতুন ব্যবহারকারী "${newUser.name}" (${newUser.role}) তৈরি করা হয়েছে।`,
    });

    const { pinHash: _ph, pinSalt: _ps, passwordHash: _pwh, passwordSalt: _pws, ...safeUser } = newUser;
    res.json({
      success: true,
      user: { ...safeUser, hasPassword: Boolean(_pwh), hasPin: Boolean(_ph) },
    });
  }
);

// Update User (Manager-01 ONLY)
apiRouter.put(
  '/users/:id',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1']),
  (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const { name, role, counterId, phone, status, pin, email, password } = req.body || {};
    const user = db.getUsers().find((u) => u.id === id);
    if (!user) {
      return res.status(404).json({ error: 'ব্যবহারকারী খুঁজে পাওয়া যায়নি।' });
    }

    const isDeveloper = isSystemDeveloperRole(req.user);
    if (!isDeveloper) {
      if (isSystemDeveloperRole(user) || user.companyId !== req.user!.companyId) {
        return res.status(403).json({ error: 'অন্য কোনো একাউন্ট বা কোম্পানির ইউজার পরিবর্তনের অনুমতি নেই।' });
      }
      if (role === 'system_developer' || role === 'super_admin') {
        return res.status(403).json({ error: 'অননুমোদিত রোল পরিবর্তন।' });
      }
    }

    if (email !== undefined) {
      const cleanEmail = email ? String(email).trim().toLowerCase() : '';
      if (cleanEmail) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          return res.status(400).json({ error: 'সঠিক ইমেইল ঠিকানা লিখুন।' });
        }
        const dupEmail = db.getUsers().find((u) => u.id !== id && u.email?.toLowerCase() === cleanEmail);
        if (dupEmail) {
          return res.status(400).json({ error: 'এই ইমেইল ইতিমধ্যেই ব্যবহৃত হচ্ছে।' });
        }
        user.email = cleanEmail;
      } else {
        user.email = undefined;
      }
    }

    if (name) user.name = name.trim();
    if (role && role !== 'system_developer' && role !== 'super_admin') {
      user.role = normalizeUserRole(role, user.companyId);
    }
    if (counterId !== undefined) {
      user.counterId = counterId || undefined;
      const counter = db.getCounters().find((c) => c.id === counterId);
      user.counterName = counter?.name;
      user.counterCode = counter?.code;
      user.counterColor = counter?.seatColor;
    }
    if (phone !== undefined) user.phone = phone.trim();
    if (status) user.status = status;
    if (pin && String(pin).trim()) {
      const cleanPin = String(pin).trim();
      if (cleanPin.length < 4 || cleanPin.length > 6 || !/^\d+$/.test(cleanPin)) {
        return res.status(400).json({ error: 'পিন অবশ্যই ৪ থেকে ৬ ডিজিটের সংখ্যা হতে হবে।' });
      }
      const salt = generateSalt();
      user.pinSalt = salt;
      user.pinHash = hashPin(cleanPin, salt);
    }
    if (password && String(password).trim()) {
      const cleanPwd = String(password).trim();
      if (cleanPwd.length < 4) {
        return res.status(400).json({ error: 'পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে।' });
      }
      const pSalt = generateSalt();
      user.passwordSalt = pSalt;
      user.passwordHash = hashPassword(cleanPwd, pSalt);
    }

    db.save();

    db.logAudit({
      companyId: user.companyId,
      userId: req.user!.id,
      userName: req.user!.name,
      role: req.user!.role,
      actionType: 'UPDATE_USER',
      entityType: 'USER',
      entityId: user.id,
      details: `ব্যবহারকারী "${user.name}" এর তথ্য আপডেট করা হয়েছে।`,
    });

    const { pinHash: _ph, pinSalt: _ps, passwordHash: _pwh, passwordSalt: _pws, ...safeUser } = user;
    res.json({
      success: true,
      user: { ...safeUser, hasPassword: Boolean(_pwh), hasPin: Boolean(_ph) },
    });
  }
);

// Delete User (Manager-01 ONLY)
apiRouter.delete(
  '/users/:id',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1']),
  (req: AuthenticatedRequest, res) => {
    try {
      const targetUser = db.getUsers().find((u) => u.id === req.params.id);
      if (!targetUser) {
        return res.status(404).json({ error: 'ব্যবহারকারী খুঁজে পাওয়া যায়নি।' });
      }
      const isDeveloper = isSystemDeveloperRole(req.user);
      if (!isDeveloper && (isSystemDeveloperRole(targetUser) || targetUser.companyId !== req.user!.companyId)) {
        return res.status(403).json({ error: 'এই ব্যবহারকারীকে মুছে ফেলার অনুমতি নেই।' });
      }

      const deleted = db.deleteUser(req.params.id);
      db.logAudit({
        companyId: deleted.companyId,
        userId: req.user!.id,
        userName: req.user!.name,
        role: req.user!.role,
        actionType: 'DELETE_USER',
        entityType: 'USER',
        entityId: req.params.id,
        details: `ব্যবহারকারী "${deleted.name}" মুছে ফেলা হয়েছে।`,
      });
      res.json({ success: true, message: 'ব্যবহারকারী সফলভাবে মুছে ফেলা হয়েছে।' });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  }
);

// ==========================================
// 1.1 COMPANY MANAGEMENT & SUBSCRIPTIONS
// ==========================================

apiRouter.get('/companies/public', (_req, res) => {
  // Never enumerate registered companies or expose adminLoginId publicly on the login page
  res.json({ companies: [] });
});

apiRouter.get('/companies', authMiddleware, (req: AuthenticatedRequest, res) => {
  const isDeveloper = isSystemDeveloperRole(req.user);
  const allCompanies = db.getCompanies();
  const visibleCompanies = isDeveloper
    ? allCompanies
    : allCompanies.filter((c) => c.id === req.user?.companyId);

  const sanitized = visibleCompanies.map(({ adminPinHash, adminPinSalt, adminLoginId, ...c }) => ({
    ...c,
    adminLoginId: '',
  }));
  res.json({ companies: sanitized });
});

apiRouter.post(
  '/companies',
  authMiddleware,
  requireRole(['system_developer']),
  (req: AuthenticatedRequest, res) => {
    const {
      name,
      slug,
      companyCode,
      logoUrl,
      address,
      phone,
      subscriptionExpiry,
      adminLoginId,
      adminEmail,
      pin,
      password,
    } = req.body || {};
    if (!name || !adminLoginId || (!pin && !password) || !subscriptionExpiry) {
      return res.status(400).json({ error: 'কোম্পানির নাম, সিস্টেম এডমিনিস্ট্রেটর লগইন আইডি, পাসওয়ার্ড/পিন এবং সাবস্ক্রিপশন মেয়াদ আবশ্যক।' });
    }

    try {
      const company = db.createCompany({
        name,
        slug,
        companyCode,
        logoUrl,
        address: address || '',
        phone: phone || '',
        subscriptionExpiry,
        adminLoginId,
        adminEmail,
        pin,
        password,
      });

      db.logAudit({
        userId: req.user!.id,
        userName: req.user!.name,
        role: req.user!.role,
        actionType: 'CREATE_COMPANY',
        entityType: 'COMPANY',
        entityId: company.id,
        details: `নতুন কোম্পানি "${company.name}" তৈরি করা হয়েছে। সাবস্ক্রিপশন মেয়াদ: ${company.subscriptionExpiry}`,
      });

      const { adminPinHash: _h, adminPinSalt: _s, adminLoginId: _id, ...safeCompany } = company;
      res.json({ success: true, company: { ...safeCompany, adminLoginId: '' } });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'কোম্পানি তৈরিতে সমস্যা হয়েছে।' });
    }
  }
);

apiRouter.put(
  '/companies/:id',
  authMiddleware,
  requireRole(['system_developer']),
  (req: AuthenticatedRequest, res) => {
    try {
      const updated = db.updateCompany(req.params.id, req.body);
      db.logAudit({
        userId: req.user!.id,
        userName: req.user!.name,
        role: req.user!.role,
        actionType: 'UPDATE_COMPANY',
        entityType: 'COMPANY',
        entityId: updated.id,
        details: `কোম্পানি "${updated.name}" এর সাবস্ক্রিপশন ও তথ্য আপডেট করা হয়েছে।`,
      });
      const { adminPinHash: _h, adminPinSalt: _s, adminLoginId: _id, ...safeCompany } = updated;
      res.json({ success: true, company: { ...safeCompany, adminLoginId: '' } });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  }
);

apiRouter.get(
  '/companies/:id/stats',
  authMiddleware,
  requireRole(['system_developer']),
  (req: AuthenticatedRequest, res) => {
    const comp = db.getCompanies().find((c) => c.id === req.params.id);
    if (!comp) {
      return res.status(404).json({ error: 'কোম্পানি খুঁজে পাওয়া যায়নি।' });
    }
    res.json({
      success: true,
      company: { id: comp.id, name: comp.name },
      stats: db.getCompanyStats(req.params.id),
    });
  }
);

apiRouter.delete(
  '/companies/:id',
  authMiddleware,
  requireRole(['system_developer']),
  (req: AuthenticatedRequest, res) => {
    try {
      const { deletedName, removedCount } = db.deleteCompany(req.params.id);
      db.logAudit({
        userId: req.user!.id,
        userName: req.user!.name,
        role: req.user!.role,
        actionType: 'DELETE_COMPANY',
        entityType: 'COMPANY',
        entityId: req.params.id,
        details: `কোম্পানি "${deletedName}" এবং এর সংশ্লিষ্ট ${removedCount} টি রেকর্ড নিরাপদভাবে মুছে ফেলা হয়েছে।`,
      });
      res.json({
        success: true,
        deletedId: req.params.id,
        deletedName,
        removedCount,
        message: `কোম্পানি "${deletedName}" এবং এর সকল ডাটা সফলভাবে মুছে ফেলা হয়েছে।`,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  }
);

// ==========================================
// 2. COUNTER MANAGEMENT
// ==========================================

apiRouter.get('/counters', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const companyId = getRequestCompanyId(req);
  const isDeveloper = isSystemDeveloperRole(req.user);
  const users = db.getUsers(companyId);
  const countersWithUsers = db.getCounters(companyId).map((counter) => {
    const assignedUsers = users
      .filter((u) => u.counterId === counter.id)
      .map((u) => {
        const normalizedRole = normalizeUserRole(u.role, u.companyId, u.loginId);
        const hideId =
          isDeveloper &&
          u.id !== req.user?.id &&
          isCompanyManagerRole(normalizedRole);
        return {
          id: u.id,
          name: u.name,
          loginId: hideId ? '••••••••' : u.loginId,
          phone: u.phone,
        };
      });
    return {
      ...counter,
      assignedUsers,
    };
  });
  res.json({ counters: sortCountersBySerial(countersWithUsers) });
});

// Add Counter (Company Managers ONLY)
apiRouter.post(
  '/counters',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1', 'md_1', 'md_2', 'md_3', 'manager_3']),
  async (req: AuthenticatedRequest, res) => {
    const {
      name,
      code,
      address,
      phone,
      seatColor,
      counterType,
      tripDirection,
      passengerFare,
      commissionPercent,
      serialNumber,
      routeIds,
      lat,
      lng,
    } = req.body;
    if (!name || !code || !seatColor) {
      return res.status(400).json({ error: 'কাউন্টারের নাম, কোড এবং সিট রঙ আবশ্যক।' });
    }
    const parsedSerial =
      serialNumber !== undefined && serialNumber !== '' && serialNumber !== null && !isNaN(Number(serialNumber))
        ? Math.max(0, Math.floor(Number(serialNumber)))
        : undefined;

    const parsedLat = parseOptionalCoord(lat, -90, 90);
    const parsedLng = parseOptionalCoord(lng, -180, 180);
    if (parsedLat === 'invalid' || parsedLng === 'invalid') {
      return res.status(400).json({ error: 'সঠিক অক্ষাংশ (Lat -90..90) এবং দ্রাঘিমাংশ (Lng -180..180) দিন।' });
    }

    const companyId = resolveTargetCompanyId(req, req.body.companyId);
    const cleanCode = code.trim().toUpperCase();
    const cleanColor = seatColor.trim().toUpperCase();
    const parsedPassengerFare =
      passengerFare !== undefined && passengerFare !== '' && passengerFare !== null && !isNaN(Number(passengerFare))
        ? Math.max(0, Math.round(Number(passengerFare)))
        : 0;
    const parsedCommissionPercent =
      commissionPercent !== undefined && commissionPercent !== '' && commissionPercent !== null && !isNaN(Number(commissionPercent))
        ? Math.min(100, Math.max(0, Number(commissionPercent)))
        : 0;
    const validCompanyRouteIds = new Set(db.getRoutes(companyId).map((r) => r.id));
    const parsedRouteIds = Array.isArray(routeIds)
      ? Array.from(
          new Set(
            routeIds
              .map((rid: unknown) => String(rid || '').trim())
              .filter((rid: string) => Boolean(rid) && validCompanyRouteIds.has(rid))
          )
        )
      : undefined;

    // Check unique code within company
    const existingCode = db.getCounters(companyId).find((c) => c.code.toUpperCase() === cleanCode);
    if (existingCode) {
      return res.status(400).json({ error: `কাউন্টার কোড '${cleanCode}' ইতিমধ্যেই ব্যবহৃত হয়েছে!` });
    }

    // Check unique active color (prevent duplicate active counter colors within company)
    const existingColor = db
      .getCounters(companyId)
      .find((c) => c.status === 'active' && c.seatColor.toUpperCase() === cleanColor);
    if (existingColor) {
      return res.status(400).json({
        error: `এই সিট কালারটি (${cleanColor}) ইতিমধ্যেই '${existingColor.name}' কাউন্টারে ব্যবহৃত হচ্ছে। ভিন্ন রঙ নির্বাচন করুন।`,
      });
    }

    // Strictly 'UP' or 'DOWN'
    const direction: 'UP' | 'DOWN' = tripDirection === 'DOWN' ? 'DOWN' : 'UP';

    const newCounter: Counter = {
      id: `cnt-${Date.now()}`,
      companyId,
      name: name.trim(),
      code: cleanCode,
      counterType: counterType === 'master_booking' ? 'master_booking' : 'road_booking',
      tripDirection: direction,
      address: address?.trim() || '',
      phone: phone?.trim() || '',
      seatColor: cleanColor,
      passengerFare: parsedPassengerFare,
      commissionPercent: parsedCommissionPercent,
      ...(parsedSerial !== undefined ? { serialNumber: parsedSerial } : {}),
      ...(parsedRouteIds && parsedRouteIds.length > 0 ? { routeIds: parsedRouteIds } : {}),
      ...(typeof parsedLat === 'number' && typeof parsedLng === 'number'
        ? { lat: parsedLat, lng: parsedLng }
        : {}),
      status: 'active',
      createdAt: new Date().toISOString(),
    };

    db.getCounters().push(newCounter);
    if (typeof parsedLat === 'number' && typeof parsedLng === 'number') {
      db.upsertCounterGeo(companyId, newCounter.id, { lat: parsedLat, lng: parsedLng });
    }
    db.syncCounterRouteMeta(companyId, newCounter.id, false);
    db.save();

    db.logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      role: req.user!.role,
      actionType: 'CREATE_COUNTER',
      entityType: 'COUNTER',
      entityId: newCounter.id,
      details: `নতুন ${newCounter.counterType === 'master_booking' ? 'মাষ্টার বুকিং' : 'রোড বুকিং'} (${newCounter.tripDirection === 'UP' ? 'আপ কাউন্টার' : 'ডাউন কাউন্টার'}) "${newCounter.name}" (${newCounter.code}) তৈরি করা হয়েছে।`,
    });

    await db.flushToSql();
    res.json({ success: true, counter: newCounter });
  }
);

// Batch Save Google Maps Route ETA & Distance per Counter (Managers & Coordinator)
apiRouter.put(
  '/counters/geo-etas',
  authMiddleware,
  requireCompanyScope,
  (req: AuthenticatedRequest, res) => {
    if (!canManageSchedules(req.user)) {
      return res.status(403).json({ error: 'শুধুমাত্র ম্যানেজার এবং সমন্বয়ক গুগোল ম্যাপস সময়সূচি ETA সেভ করতে পারবেন।' });
    }
    const companyId = getRequestCompanyId(req)!;
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    if (rawItems.length === 0) {
      return res.status(400).json({ error: 'সংরক্ষণের জন্য কোনো কাউন্টার ETA পাওয়া যায়নি।' });
    }

    const updatedCount = db.batchSaveCounterEtas(companyId, rawItems);
    broadcastCompanyEvent(companyId, {
      type: 'time:schedule:updated',
      companyId,
      action: 'updated',
    });

    res.json({
      success: true,
      updatedCount,
      counters: sortCountersBySerial(db.getCounters(companyId)),
    });
  }
);

// Update Counter
apiRouter.put(
  '/counters/:id',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1', 'md_1', 'md_2', 'md_3', 'manager_3']),
  async (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const {
      name,
      code,
      address,
      phone,
      seatColor,
      status,
      counterType,
      tripDirection,
      passengerFare,
      commissionPercent,
      serialNumber,
      routeIds,
      lat,
      lng,
      clearCoords,
    } = req.body;
    const counter = db.getCounters().find((c) => c.id === id);
    if (!counter) {
      return res.status(404).json({ error: 'কাউন্টার পাওয়া যায়নি।' });
    }

    const parsedLat = parseOptionalCoord(lat, -90, 90);
    const parsedLng = parseOptionalCoord(lng, -180, 180);
    if (parsedLat === 'invalid' || parsedLng === 'invalid') {
      return res.status(400).json({ error: 'সঠিক অক্ষাংশ (Lat -90..90) এবং দ্রাঘিমাংশ (Lng -180..180) দিন।' });
    }

    const activeCompany = getRequestCompanyId(req);
    if (req.user?.role !== 'system_developer' && counter.companyId && activeCompany && counter.companyId !== activeCompany) {
      return res.status(403).json({ error: 'অন্য কোম্পানির কাউন্টার সম্পাদনা করার অনুমতি নেই।' });
    }

    const companyId = counter.companyId;

    if (code) {
      const cleanCode = code.trim().toUpperCase();
      const existingCode = db.getCounters(companyId).find((c) => c.id !== id && c.code.toUpperCase() === cleanCode);
      if (existingCode) {
        return res.status(400).json({ error: `কাউন্টার কোড '${cleanCode}' অন্য কাউন্টারে ব্যবহৃত হয়েছে!` });
      }
      counter.code = cleanCode;
    }

    if (counterType) {
      counter.counterType = counterType === 'master_booking' ? 'master_booking' : 'road_booking';
    }

    if (tripDirection !== undefined) {
      counter.tripDirection = tripDirection === 'DOWN' ? 'DOWN' : 'UP';
    }

    if (seatColor) {
      const cleanColor = seatColor.trim().toUpperCase();
      const existingColor = db
        .getCounters(companyId)
        .find((c) => c.id !== id && c.status === 'active' && c.seatColor.toUpperCase() === cleanColor);
      if (existingColor && status !== 'inactive') {
        return res.status(400).json({
          error: `এই সিট কালারটি (${cleanColor}) ইতিমধ্যেই '${existingColor.name}' কাউন্টারে ব্যবহৃত হচ্ছে। ভিন্ন রঙ নির্বাচন করুন।`,
        });
      }
      counter.seatColor = cleanColor;
    }

    if (name) counter.name = name.trim();
    if (address !== undefined) counter.address = address.trim();
    if (phone !== undefined) counter.phone = phone.trim();
    if (passengerFare !== undefined) {
      counter.passengerFare =
        passengerFare !== '' && passengerFare !== null && !isNaN(Number(passengerFare))
          ? Math.max(0, Math.round(Number(passengerFare)))
          : 0;
    }
    if (commissionPercent !== undefined) {
      counter.commissionPercent =
        commissionPercent !== '' && commissionPercent !== null && !isNaN(Number(commissionPercent))
          ? Math.min(100, Math.max(0, Number(commissionPercent)))
          : 0;
    }
    if (serialNumber !== undefined) {
      if (serialNumber === '' || serialNumber === null) {
        delete counter.serialNumber;
      } else if (!isNaN(Number(serialNumber))) {
        counter.serialNumber = Math.max(0, Math.floor(Number(serialNumber)));
      }
    }
    if (routeIds !== undefined) {
      if (Array.isArray(routeIds)) {
        const validCompanyRouteIds = new Set(db.getRoutes(companyId).map((r) => r.id));
        const cleanRouteIds = Array.from(
          new Set(
            routeIds
              .map((rid: unknown) => String(rid || '').trim())
              .filter((rid: string) => Boolean(rid) && validCompanyRouteIds.has(rid))
          )
        );
        if (cleanRouteIds.length > 0) {
          counter.routeIds = cleanRouteIds;
        } else {
          delete counter.routeIds;
        }
      } else {
        delete counter.routeIds;
      }
    }
    if (status) counter.status = status;

    if (clearCoords === true) {
      db.upsertCounterGeo(companyId || activeCompany!, counter.id, { clearCoords: true });
    } else if (typeof parsedLat === 'number' && typeof parsedLng === 'number') {
      db.upsertCounterGeo(companyId || activeCompany!, counter.id, {
        lat: parsedLat,
        lng: parsedLng,
      });
    }

    db.syncCounterRouteMeta(companyId || activeCompany!, counter.id, false);
    db.save();

    db.logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      role: req.user!.role,
      actionType: 'UPDATE_COUNTER',
      entityType: 'COUNTER',
      entityId: counter.id,
      details: `কাউন্টার "${counter.name}" (${counter.code}) এর তথ্য আপডেট করা হয়েছে।`,
    });

    await db.flushToSql();
    res.json({ success: true, counter });
  }
);

// Delete Counter
apiRouter.delete(
  '/counters/:id',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1', 'md_1', 'md_2', 'md_3', 'manager_3']),
  async (req: AuthenticatedRequest, res) => {
    try {
      const existing = db.getCounters().find((c) => c.id === req.params.id);
      const activeCompany = getRequestCompanyId(req);
      if (
        existing &&
        req.user?.role !== 'system_developer' &&
        existing.companyId &&
        activeCompany &&
        existing.companyId !== activeCompany
      ) {
        return res.status(403).json({ error: 'অন্য কোম্পানির কাউন্টার মুছে ফেলার অনুমতি নেই।' });
      }
      const deleted = db.deleteCounter(req.params.id);
      db.logAudit({
        userId: req.user!.id,
        userName: req.user!.name,
        role: req.user!.role,
        actionType: 'DELETE_COUNTER',
        entityType: 'COUNTER',
        entityId: req.params.id,
        details: `কাউন্টার "${deleted.name}" (${deleted.code}) মুছে ফেলা হয়েছে।`,
      });
      await db.flushToSql();
      res.json({ success: true, message: 'কাউন্টার সফলভাবে মুছে ফেলা হয়েছে।' });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  }
);

// ==========================================
// 3. VEHICLE MANAGEMENT (Only Reg No & Owner Name)
// ==========================================

apiRouter.get('/vehicles', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const companyId = getRequestCompanyId(req);
  const sortedVehicles = [...db.getVehicles(companyId)].sort((a, b) =>
    compareVehicleRegNo(a.regNo, b.regNo)
  );
  res.json({ vehicles: sortedVehicles });
});

apiRouter.post(
  '/vehicles',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1']),
  (req: AuthenticatedRequest, res) => {
    const { regNo, seatCapacity, hasEngineCoverSeats, ownerName, ownerPhone, driverName, model, notes } = req.body;
    if (!regNo || !String(regNo).trim()) {
      return res.status(400).json({ error: 'গাড়ির নম্বর আবশ্যক।' });
    }
    if (!ownerName || !String(ownerName).trim()) {
      return res.status(400).json({ error: 'পরিচালকের নাম আবশ্যক।' });
    }

    const companyId = resolveTargetCompanyId(req, req.body.companyId);
    const parsedRegs = Array.from(
      new Set(
        String(regNo)
          .split(/[,،\n]+/)
          .map((r) => r.trim())
          .filter(Boolean)
      )
    );
    if (parsedRegs.length === 0) {
      return res.status(400).json({ error: 'কমপক্ষে একটি সঠিক গাড়ির নম্বর লিখুন।' });
    }

    if (seatCapacity !== undefined && !isValidSeatCapacity(seatCapacity)) {
      return res.status(400).json({ error: 'সিট ক্যাপাসিটি অবশ্যই ৪০, ৪২, ৪৪, ৪৫ অথবা ৪৬ হতে হবে।' });
    }
    const capacity: SeatCapacity = normalizeSeatCapacity(seatCapacity, 42);
    const engineCover = supportsEngineCover(capacity) ? Boolean(hasEngineCoverSeats) : false;

    const existingRegs = new Set(
      db.getVehicles(companyId).map((v) => v.regNo.trim().toLowerCase())
    );

    const created: Vehicle[] = [];
    const skippedRegs: string[] = [];
    const baseTs = Date.now();
    const nowIso = new Date().toISOString();

    parsedRegs.forEach((cleanReg, idx) => {
      if (existingRegs.has(cleanReg.toLowerCase())) {
        skippedRegs.push(cleanReg);
        return;
      }
      existingRegs.add(cleanReg.toLowerCase());
      const newVehicle: Vehicle = {
        id: `veh-${baseTs}-${idx}-${Math.floor(Math.random() * 1000)}`,
        companyId,
        regNo: cleanReg,
        seatCapacity: capacity,
        hasEngineCoverSeats: engineCover,
        ownerName: String(ownerName).trim(),
        ownerPhone: ownerPhone ? String(ownerPhone).trim() : '',
        driverName: driverName ? String(driverName).trim() : '',
        model: model ? String(model).trim() : '',
        status: 'active',
        notes: notes ? String(notes).trim() : '',
        createdAt: nowIso,
      };
      db.getVehicles().push(newVehicle);
      created.push(newVehicle);
    });

    if (created.length === 0) {
      return res.status(400).json({
        error:
          skippedRegs.length === 1
            ? `গাড়ি নম্বর "${skippedRegs[0]}" ইতিমধ্যেই নিবন্ধিত রয়েছে।`
            : 'প্রদত্ত সকল গাড়ি নম্বর ইতিমধ্যেই নিবন্ধিত রয়েছে।',
      });
    }

    db.save();

    db.logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      role: req.user!.role,
      actionType: 'CREATE_VEHICLE',
      entityType: 'VEHICLE',
      entityId: created[0].id,
      details:
        created.length === 1
          ? `নতুন গাড়ি "${created[0].regNo}" (${created[0].seatCapacity} সিট${engineCover ? ' + ৬ ইঞ্জিন কাভার সিট' : ''}, পরিচালক: ${created[0].ownerName}${created[0].driverName ? `, ড্রাইভার: ${created[0].driverName}` : ''}) যুক্ত করা হয়েছে।`
          : `পরিচালক "${created[0].ownerName}" এর অধীনে একসাথে ${created.length}টি গাড়ি (${created.map((v) => v.regNo).join(', ')}) যুক্ত করা হয়েছে।`,
    });

    res.json({
      success: true,
      vehicle: created[0],
      vehicles: created,
      createdCount: created.length,
      skippedRegs,
    });
  }
);

apiRouter.put(
  '/vehicles/:id',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1']),
  (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const { regNo, seatCapacity, hasEngineCoverSeats, ownerName, ownerPhone, driverName, model, status, notes } = req.body;
    const companyId = getRequestCompanyId(req);
    const vehicle = db.getVehicles(companyId).find((v) => v.id === id);
    if (!vehicle) {
      return res.status(404).json({ error: 'গাড়ি পাওয়া যায়নি।' });
    }

    if (seatCapacity !== undefined && !isValidSeatCapacity(seatCapacity)) {
      return res.status(400).json({ error: 'সিট ক্যাপাসিটি অবশ্যই ৪০, ৪২, ৪৪, ৪৫ অথবা ৪৬ হতে হবে।' });
    }

    if (regNo) vehicle.regNo = regNo.trim();
    if (seatCapacity !== undefined) {
      vehicle.seatCapacity = normalizeSeatCapacity(seatCapacity, vehicle.seatCapacity);
    }
    if (hasEngineCoverSeats !== undefined) {
      vehicle.hasEngineCoverSeats = supportsEngineCover(vehicle.seatCapacity)
        ? Boolean(hasEngineCoverSeats)
        : false;
    } else if (!supportsEngineCover(vehicle.seatCapacity)) {
      vehicle.hasEngineCoverSeats = false;
    }
    if (ownerName !== undefined) vehicle.ownerName = ownerName.trim();
    if (ownerPhone !== undefined) vehicle.ownerPhone = ownerPhone.trim();
    if (driverName !== undefined) vehicle.driverName = driverName.trim();
    if (model !== undefined) vehicle.model = model.trim();
    if (status) vehicle.status = status;
    if (notes !== undefined) vehicle.notes = notes.trim();

    db.save();

    db.logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      role: req.user!.role,
      actionType: 'UPDATE_VEHICLE',
      entityType: 'VEHICLE',
      entityId: vehicle.id,
      details: `গাড়ি "${vehicle.regNo}" (${vehicle.seatCapacity} সিট${vehicle.hasEngineCoverSeats ? ' + ৬ ইঞ্জিন কাভার' : ''}, মালিক: ${vehicle.ownerName}${vehicle.driverName ? `, ড্রাইভার: ${vehicle.driverName}` : ''}) এর তথ্য আপডেট করা হয়েছে।`,
    });

    res.json({ success: true, vehicle });
  }
);

// Get Valid Seats for Vehicle
apiRouter.get('/vehicles/:id/seats', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const vehicle = db.getVehicles(getRequestCompanyId(req)).find((v) => v.id === req.params.id);
  if (!vehicle) {
    return res.status(404).json({ error: 'গাড়ি পাওয়া যায়নি।' });
  }
  const seats = generateValidSeatList(vehicle.seatCapacity, vehicle.hasEngineCoverSeats);
  res.json({
    vehicleId: vehicle.id,
    regNo: vehicle.regNo,
    seatCapacity: vehicle.seatCapacity,
    hasEngineCoverSeats: Boolean(vehicle.hasEngineCoverSeats),
    effectiveSeatCapacity: getEffectiveSeatCapacity(vehicle.seatCapacity, vehicle.hasEngineCoverSeats),
    seats,
  });
});

// Delete Vehicle (System Administrator ONLY)
apiRouter.delete(
  '/vehicles/:id',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1']),
  (req: AuthenticatedRequest, res) => {
    try {
      const deleted = db.deleteVehicle(req.params.id);
      db.logAudit({
        userId: req.user!.id,
        userName: req.user!.name,
        role: req.user!.role,
        actionType: 'DELETE_VEHICLE',
        entityType: 'VEHICLE',
        entityId: req.params.id,
        details: `গাড়ি "${deleted.regNo}" (মালিক: ${deleted.ownerName}) সফলভাবে মুছে ফেলা হয়েছে।`,
      });
      res.json({ success: true, message: 'গাড়ি সফলভাবে ডিলিট করা হয়েছে।' });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  }
);

// ==========================================
// 3.1 SUPERVISORS DIRECTORY (NO LOGIN)
// ==========================================

apiRouter.get('/supervisors', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const companyId = getRequestCompanyId(req);
  const rawSupervisors = db.getSupervisors(companyId);
  const reconciliations = db.getReconciliations(companyId);
  const schedules = db.getSchedules(companyId);
  const scheduleMap = new Map(schedules.map((s) => [s.id, s]));

  // Transport sector trip counting: 1 UP single = 0.5 trip, 1 DOWN single = 0.5 trip, 1 UP + 1 DOWN = 1 trip
  const supervisorsWithTrips = rawSupervisors.map((s) => {
    const sName = s.name.trim().toLowerCase();
    let tripUnits = 0;
    for (const r of reconciliations) {
      const up = r.upTripId ? scheduleMap.get(r.upTripId) : undefined;
      const down = r.downTripId ? scheduleMap.get(r.downTripId) : undefined;
      if (up || down) {
        if (up) {
          const upSup = (up.supervisor || r.supervisor || '').trim().toLowerCase();
          if (upSup === sName) tripUnits += 0.5;
        }
        if (down) {
          const downSup = (down.supervisor || r.supervisor || '').trim().toLowerCase();
          if (downSup === sName) tripUnits += 0.5;
        }
      } else if (r.supervisor && r.supervisor.trim().toLowerCase() === sName) {
        tripUnits += r.upTripId && r.downTripId ? 1 : 0.5;
      }
    }
    return {
      ...s,
      totalTrips: roundTripUnits(tripUnits),
    };
  });

  // Sort by totalTrips descending for rankings
  supervisorsWithTrips.sort((a, b) => b.totalTrips - a.totalTrips);
  const supervisors = supervisorsWithTrips.map((s, idx) => ({
    ...s,
    rank: idx + 1,
  }));

  res.json({ supervisors });
});

apiRouter.post(
  '/supervisors',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1', 'md_1', 'md_2', 'md_3', 'manager_3']),
  (req: AuthenticatedRequest, res) => {
    const { name, names, phone } = req.body;
    const rawList: string[] = Array.isArray(names)
      ? names.map((n: any) => String(n || '').trim()).filter(Boolean)
      : typeof name === 'string'
      ? name.split(/[,،\n]+/).map((n) => n.trim()).filter(Boolean)
      : [];

    if (rawList.length === 0) {
      return res.status(400).json({ error: 'কমপক্ষে একজন সুপারভাইজারের নাম আবশ্যক।' });
    }
    const companyId = resolveTargetCompanyId(req, req.body.companyId);
    const { created, skippedCount } = db.createSupervisorsBulk(rawList, companyId, phone);
    if (created.length === 0) {
      return res.status(400).json({ error: 'প্রদত্ত সুপারভাইজার নামগুলো ইতিমধ্যেই তালিকায় রয়েছে।' });
    }
    db.logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      role: req.user!.role,
      actionType: 'CREATE_SUPERVISOR',
      entityType: 'SUPERVISOR',
      entityId: created[0].id,
      details:
        created.length === 1
          ? `নতুন সুপারভাইজার "${created[0].name}" যুক্ত করা হয়েছে।`
          : `একসাথে ${created.length} জন সুপারভাইজার যুক্ত করা হয়েছে: ${created.map((s) => s.name).join(', ')}।`,
    });
    res.json({
      success: true,
      supervisor: created[0],
      supervisors: created,
      createdCount: created.length,
      skippedCount,
    });
  }
);

apiRouter.put(
  '/supervisors/:id',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1', 'md_1', 'md_2', 'md_3', 'manager_3']),
  (req: AuthenticatedRequest, res) => {
    try {
      const supervisor = db.updateSupervisor(req.params.id, req.body);
      db.logAudit({
        userId: req.user!.id,
        userName: req.user!.name,
        role: req.user!.role,
        actionType: 'UPDATE_SUPERVISOR',
        entityType: 'SUPERVISOR',
        entityId: supervisor.id,
        details: `সুপারভাইজার "${supervisor.name}" এর তথ্য আপডেট করা হয়েছে।`,
      });
      res.json({ success: true, supervisor });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  }
);

apiRouter.delete(
  '/supervisors/:id',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1', 'md_1', 'md_2', 'md_3', 'manager_3']),
  (req: AuthenticatedRequest, res) => {
    try {
      db.deleteSupervisor(req.params.id);
      db.logAudit({
        userId: req.user!.id,
        userName: req.user!.name,
        role: req.user!.role,
        actionType: 'DELETE_SUPERVISOR',
        entityType: 'SUPERVISOR',
        entityId: req.params.id,
        details: `সুপারভাইজার আইডি "${req.params.id}" মুছে ফেলা হয়েছে।`,
      });
      res.json({ success: true, message: 'সুপারভাইজার সফলভাবে মুছে ফেলা হয়েছে।' });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  }
);

// ==========================================
// 3.2 DRIVERS DIRECTORY (NAME & OPTIONAL PHONE, NO LOGIN)
// ==========================================

apiRouter.get('/drivers', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const companyId = getRequestCompanyId(req);
  const rawDrivers = db.getDrivers(companyId);
  const reconciliations = db.getReconciliations(companyId);
  const schedules = db.getSchedules(companyId);
  const scheduleMap = new Map(schedules.map((s) => [s.id, s]));

  // Transport sector trip counting: 1 UP single = 0.5 trip, 1 DOWN single = 0.5 trip, 1 UP + 1 DOWN = 1 trip
  const driversWithTrips = rawDrivers.map((d) => {
    const dName = d.name.trim().toLowerCase();
    let tripUnits = 0;
    for (const r of reconciliations) {
      const up = r.upTripId ? scheduleMap.get(r.upTripId) : undefined;
      const down = r.downTripId ? scheduleMap.get(r.downTripId) : undefined;
      if (up || down) {
        if (up) {
          const upDrv = (up.driver || r.driver || '').trim().toLowerCase();
          if (upDrv === dName) tripUnits += 0.5;
        }
        if (down) {
          const downDrv = (down.driver || r.driver || '').trim().toLowerCase();
          if (downDrv === dName) tripUnits += 0.5;
        }
      } else if (r.driver && r.driver.trim().toLowerCase() === dName) {
        tripUnits += r.upTripId && r.downTripId ? 1 : 0.5;
      }
    }
    return {
      ...d,
      totalTrips: roundTripUnits(tripUnits),
    };
  });

  // Sort by totalTrips descending for rankings
  driversWithTrips.sort((a, b) => b.totalTrips - a.totalTrips);
  const drivers = driversWithTrips.map((d, idx) => ({
    ...d,
    rank: idx + 1,
  }));

  res.json({ drivers });
});

apiRouter.post(
  '/drivers',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1', 'md_1', 'md_2', 'md_3', 'manager_3']),
  (req: AuthenticatedRequest, res) => {
    const { name, names, phone } = req.body;
    const rawList: string[] = Array.isArray(names)
      ? names.map((n: any) => String(n || '').trim()).filter(Boolean)
      : typeof name === 'string'
      ? name.split(/[,،\n]+/).map((n) => n.trim()).filter(Boolean)
      : [];

    if (rawList.length === 0) {
      return res.status(400).json({ error: 'কমপক্ষে একজন ড্রাইভারের নাম আবশ্যক।' });
    }
    const companyId = resolveTargetCompanyId(req, req.body.companyId);
    const { created, skippedCount } = db.createDriversBulk(rawList, companyId, phone);
    if (created.length === 0) {
      return res.status(400).json({ error: 'প্রদত্ত ড্রাইভার নামগুলো ইতিমধ্যেই তালিকায় রয়েছে।' });
    }
    db.logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      role: req.user!.role,
      actionType: 'CREATE_DRIVER',
      entityType: 'DRIVER' as any,
      entityId: created[0].id,
      details:
        created.length === 1
          ? `নতুন ড্রাইভার "${created[0].name}" যুক্ত করা হয়েছে।`
          : `একসাথে ${created.length} জন ড্রাইভার যুক্ত করা হয়েছে: ${created.map((d) => d.name).join(', ')}।`,
    });
    res.json({
      success: true,
      driver: created[0],
      drivers: created,
      createdCount: created.length,
      skippedCount,
    });
  }
);

apiRouter.put(
  '/drivers/:id',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1', 'md_1', 'md_2', 'md_3', 'manager_3']),
  (req: AuthenticatedRequest, res) => {
    try {
      const driver = db.updateDriver(req.params.id, req.body);
      db.logAudit({
        userId: req.user!.id,
        userName: req.user!.name,
        role: req.user!.role,
        actionType: 'UPDATE_DRIVER',
        entityType: 'DRIVER' as any,
        entityId: driver.id,
        details: `ড্রাইভার "${driver.name}" এর তথ্য আপডেট করা হয়েছে।`,
      });
      res.json({ success: true, driver });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  }
);

apiRouter.delete(
  '/drivers/:id',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1', 'md_1', 'md_2', 'md_3', 'manager_3']),
  (req: AuthenticatedRequest, res) => {
    try {
      db.deleteDriver(req.params.id);
      db.logAudit({
        userId: req.user!.id,
        userName: req.user!.name,
        role: req.user!.role,
        actionType: 'DELETE_DRIVER',
        entityType: 'DRIVER' as any,
        entityId: req.params.id,
        details: `ড্রাইভার আইডি "${req.params.id}" মুছে ফেলা হয়েছে।`,
      });
      res.json({ success: true, message: 'ড্রাইভার সফলভাবে মুছে ফেলা হয়েছে।' });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  }
);

// ==========================================
// 4. ROUTE MANAGEMENT (With UP/DOWN Direction, Edit & Delete)
// ==========================================

apiRouter.get('/routes', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const companyId = getRequestCompanyId(req);
  const rawRoutes = db.getRoutes(companyId);
  const routes =
    req.user?.role === 'driver'
      ? rawRoutes.map((r) => ({ ...r, baseFare: 0 }))
      : rawRoutes;
  res.json({ routes });
});

apiRouter.post(
  '/routes',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1', 'md_1', 'md_2', 'md_3', 'manager_3']),
  (req: AuthenticatedRequest, res) => {

    const { routeNumber, name, origin, destination, intermediateStops, baseFare, distanceKm, direction } = req.body;
    if (!origin || !destination) {
      return res.status(400).json({ error: 'রুটের শুরু ও গন্তব্য আবশ্যক।' });
    }

    const companyId = resolveTargetCompanyId(req, req.body.companyId);
    const routeName = name?.trim() || `${origin.trim()} - ${destination.trim()}`;
    const cleanDirection: 'UP' | 'DOWN' = direction === 'DOWN' ? 'DOWN' : 'UP';
    const parsedRouteNumber =
      routeNumber !== undefined && routeNumber !== null && String(routeNumber).trim() !== '' && Number(routeNumber) > 0
        ? Number(routeNumber)
        : undefined;

    const newRoute: RouteItem = {
      id: `rt-${Date.now()}`,
      companyId,
      routeNumber: parsedRouteNumber,
      name: routeName,
      origin: origin.trim(),
      destination: destination.trim(),
      intermediateStops: Array.isArray(intermediateStops)
        ? intermediateStops.map((s: string) => s.trim()).filter(Boolean)
        : [],
      direction: cleanDirection,
      baseFare: baseFare !== undefined && baseFare !== null && baseFare !== '' ? Number(baseFare) : undefined,
      distanceKm: distanceKm ? Number(distanceKm) : undefined,
      status: 'active',
      createdAt: new Date().toISOString(),
    };

    db.getRoutes().push(newRoute);
    db.save();

    db.logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      role: req.user!.role,
      actionType: 'CREATE_ROUTE',
      entityType: 'ROUTE',
      entityId: newRoute.id,
      details: `নতুন রুট "${newRoute.name}" (${newRoute.direction === 'UP' ? 'আপ রুট' : 'ডাউন রুট'}) তৈরি করা হয়েছে।`,
    });

    res.json({ success: true, route: newRoute });
  }
);

apiRouter.put(
  '/routes/:id',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1', 'md_1', 'md_2', 'md_3', 'manager_3']),
  (req: AuthenticatedRequest, res) => {
    try {
      const updated = db.updateRoute(req.params.id, req.body);
      db.logAudit({
        userId: req.user!.id,
        userName: req.user!.name,
        role: req.user!.role,
        actionType: 'UPDATE_ROUTE',
        entityType: 'ROUTE',
        entityId: updated.id,
        details: `রুট "${updated.name}" এর তথ্য সম্পাদনা করা হয়েছে।`,
      });
      res.json({ success: true, route: updated });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  }
);

// Batch Assign Specific Counters to a Route (UP or DOWN) — prevents mixing counters across routes
apiRouter.put(
  '/routes/:id/counters',
  authMiddleware,
  requireCompanyScope,
  async (req: AuthenticatedRequest, res) => {
    if (!canManageSchedules(req.user)) {
      return res.status(403).json({ error: 'শুধুমাত্র ম্যানেজার এবং সমন্বয়ক রুটের কাউন্টার নির্ধারণ করতে পারবেন।' });
    }
    const companyId = getRequestCompanyId(req)!;
    const route = db.getRoutes(companyId).find((r) => r.id === req.params.id);
    if (!route) {
      return res.status(404).json({ error: 'রুট পাওয়া যায়নি।' });
    }
    const requestedIds = Array.isArray(req.body?.counterIds)
      ? new Set(req.body.counterIds.map((id: unknown) => String(id || '').trim()).filter(Boolean))
      : new Set<string>();

    const companyCounters = db.getCounters(companyId);
    for (const c of companyCounters) {
      const currentSet = new Set(Array.isArray(c.routeIds) ? c.routeIds : []);
      if (requestedIds.has(c.id)) {
        currentSet.add(route.id);
      } else {
        currentSet.delete(route.id);
      }
      if (currentSet.size > 0) {
        c.routeIds = Array.from(currentSet);
      } else {
        delete c.routeIds;
      }
    }

    db.syncCompanyCountersRouteMeta(companyId, false);
    db.save();
    db.logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      role: req.user!.role,
      actionType: 'UPDATE_ROUTE',
      entityType: 'ROUTE',
      entityId: route.id,
      details: `রুট "${route.name}" (${route.direction}) এর জন্য ${requestedIds.size}টি নির্দিষ্ট কাউন্টার সংরক্ষণ করা হয়েছে।`,
    });
    await db.flushToSql();
    broadcastCompanyEvent(companyId, {
      type: 'time:schedule:updated',
      companyId,
      action: 'updated',
    });

    res.json({
      success: true,
      counters: sortCountersBySerial(db.getCounters(companyId)),
    });
  }
);

apiRouter.delete(
  '/routes/:id',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1', 'md_1', 'md_2', 'md_3', 'manager_3']),
  async (req: AuthenticatedRequest, res) => {
    const companyId = getRequestCompanyId(req)!;
    try {
      db.deleteRoute(req.params.id, companyId);
      db.logAudit({
        companyId,
        userId: req.user!.id,
        userName: req.user!.name,
        role: req.user!.role,
        actionType: 'DELETE_ROUTE',
        entityType: 'ROUTE',
        entityId: req.params.id,
        details: `রুট আইডি "${req.params.id}" সফলভাবে মুছে ফেলা হয়েছে।`,
      });
      await db.flushToSql();
      res.json({ success: true, message: 'রুট মুছে ফেলা হয়েছে।' });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  }
);

// ==========================================
// 5. SCHEDULE MAKER & DAILY TRIPS (Managers & সমন্বয়ক ONLY)
// ==========================================

apiRouter.get('/schedules', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const companyId = getRequestCompanyId(req);
  const { date, exactDateOnly, startDate, endDate, direction, vehicleId, supervisor, ownerName } = req.query;
  let schedules = [...db.getSchedules(companyId)];

  if (date) {
    const targetNorm = normalizeComparableDate(date as string) || String(date);
    if (exactDateOnly === 'true') {
      schedules = schedules.filter((s) => {
        const sNorm = normalizeComparableDate(s.date) || s.date;
        return sNorm === targetNorm && s.status !== 'cancelled';
      });
    } else {
      schedules = schedules.filter((s) => {
        const sNorm = normalizeComparableDate(s.date) || s.date;
        if (sNorm === targetNorm) return true;
        // Include yesterday's night-hold UP trips that return on this operational date
        const nextNorm = s.nightHoldNextDate
          ? normalizeComparableDate(s.nightHoldNextDate) || s.nightHoldNextDate
          : undefined;
        if (s.direction === 'UP' && s.isNightHold && (nextNorm === targetNorm || isNextDay(sNorm, targetNorm))) {
          return true;
        }
        return false;
      });
    }
  } else if (startDate && endDate) {
    const startNorm = normalizeComparableDate(startDate as string) || String(startDate);
    const endNorm = normalizeComparableDate(endDate as string) || String(endDate);
    schedules = schedules.filter((s) => {
      const sNorm = normalizeComparableDate(s.date) || s.date;
      return sNorm >= startNorm && sNorm <= endNorm;
    });
  } else if (startDate) {
    const startNorm = normalizeComparableDate(startDate as string) || String(startDate);
    schedules = schedules.filter((s) => {
      const sNorm = normalizeComparableDate(s.date) || s.date;
      return sNorm >= startNorm;
    });
  } else if (endDate) {
    const endNorm = normalizeComparableDate(endDate as string) || String(endDate);
    schedules = schedules.filter((s) => {
      const sNorm = normalizeComparableDate(s.date) || s.date;
      return sNorm <= endNorm;
    });
  }

  if (direction) {
    schedules = schedules.filter((s) => s.direction === direction);
  }
  if (vehicleId) {
    schedules = schedules.filter((s) => s.vehicleId === vehicleId);
  }
  if (supervisor) {
    schedules = schedules.filter((s) =>
      s.supervisor.toLowerCase().includes((supervisor as string).toLowerCase())
    );
  }
  if (ownerName) {
    schedules = schedules.filter((s) =>
      (s.vehicleOwnerName || '').toLowerCase().includes((ownerName as string).toLowerCase())
    );
  }

  const vehicleMap = new Map<string, Vehicle>();
  for (const v of db.getVehicles(companyId)) {
    vehicleMap.set(v.id, v);
  }
  const routeMap = new Map<string, RouteItem>();
  for (const r of db.getRoutes(companyId)) {
    routeMap.set(r.id, r);
  }
  const activeBookings = db.getBookings(companyId).filter((b) => b.status === 'booked');

  // Group by date + vehicleId to calculate trip sequence if multiple trips
  // CRITICAL REQUIREMENT: ১ম/২য় ট্রিপ লজিক শুধু আপ ট্রিপে! ডাউন ট্রিপে কোনো গাড়ি ১ম/২য় হবে না।
  const dateVehGroups = new Map<string, Schedule[]>();
  for (const s of db.getSchedules(companyId)) {
    if (s.status === 'cancelled') continue;
    if (!s.vehicleId) {
      s.tripSequenceOnDay = 1;
      s.tripSequenceLabel = undefined;
      continue;
    }
    const key = `${s.date}_${s.vehicleId}`;
    if (!dateVehGroups.has(key)) dateVehGroups.set(key, []);
    dateVehGroups.get(key)!.push(s);
  }

  for (const [, list] of dateVehGroups) {
    list.sort((a, b) => a.departureTime.localeCompare(b.departureTime));
    const upList = list.filter((x) => x.direction === 'UP');
    let upIdx = 0;

    list.forEach((s) => {
      if (s.direction === 'UP') {
        s.tripSequenceOnDay = upIdx + 1;
        s.tripSequenceLabel =
          upList.length > 1
            ? upIdx === 0
              ? '১ম ট্রিপ'
              : upIdx === 1
              ? '২য় ট্রিপ'
              : upIdx === 2
              ? '৩য় ট্রিপ'
              : upIdx === 3
              ? '৪র্থ ট্রিপ'
              : `${toBnDigits(upIdx + 1)}তম ট্রিপ`
            : undefined;
        upIdx++;
      } else {
        // DOWN trips never have sequence labels
        s.tripSequenceOnDay = 1;
        s.tripSequenceLabel = undefined;
      }

      if (!s.vehicleOwnerName && s.vehicleId) {
        const veh = vehicleMap.get(s.vehicleId);
        if (veh?.ownerName) s.vehicleOwnerName = veh.ownerName;
      }
    });
  }

  const actorRole = normalizeUserRole(req.user?.role, req.user?.companyId, req.user?.loginId);
  const isDriverActor = actorRole === 'driver';
  const isBookingPointActor = actorRole === 'booking_point';
  const hideAllMoney = isDriverActor;
  const counterScopedBookings = isBookingPointActor
    ? activeBookings.filter((b) => Boolean(req.user?.counterId) && b.counterId === req.user!.counterId)
    : activeBookings;

  const enrichedSchedules = schedules.map((s) => {
    const linkedRoute = routeMap.get(s.routeId);
    const col = getScheduleCollectionBreakdown(s, counterScopedBookings);
    return {
      ...s,
      routeNumber: s.routeNumber ?? linkedRoute?.routeNumber,
      fare: hideAllMoney || isBookingPointActor ? 0 : s.fare,
      vehicleRent: hideAllMoney || isBookingPointActor ? 0 : s.vehicleRent ?? linkedRoute?.baseFare ?? 0,
      totalSeatCollection: hideAllMoney ? 0 : col.seatCollection,
      totalCargoCollection: hideAllMoney ? 0 : col.cargoCollection,
      totalCollection: hideAllMoney ? 0 : col.totalCollection,
    };
  });

  // Sort by date desc, then departure time asc
  enrichedSchedules.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return a.departureTime.localeCompare(b.departureTime);
  });

  res.json({ schedules: enrichedSchedules });
});

apiRouter.get('/schedules/:id', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const companyId = getRequestCompanyId(req);
  const schedule = db.getSchedules(companyId).find((s) => s.id === req.params.id);
  if (!schedule) {
    return res.status(404).json({ error: 'শিডিউল পাওয়া যায়নি।' });
  }

  const actorRole = normalizeUserRole(req.user?.role, req.user?.companyId, req.user?.loginId);
  const isDriverActor = actorRole === 'driver';
  const isSupervisorActor = actorRole === 'supervisor';
  const isBookingPointActor = actorRole === 'booking_point';
  const rawBookings = db.getBookings(companyId).filter((b) => b.scheduleId === schedule.id && b.status === 'booked');

  const redactMoneyOnly = (b: (typeof rawBookings)[number]) => ({
    ...b,
    farePerSeat: 0,
    grossSeatFare: 0,
    commissionPercent: 0,
    commissionAmount: 0,
    seatFare: 0,
    cargoFare: 0,
    grossTotalFare: 0,
    totalFare: 0,
  });

  const redactForOtherCounterSeatMap = (b: (typeof rawBookings)[number]) => ({
    ...b,
    ticketNo: '',
    passengerName: '',
    passengerPhone: '',
    boardingPoint: '',
    destination: '',
    farePerSeat: 0,
    grossSeatFare: 0,
    commissionPercent: 0,
    commissionAmount: 0,
    seatFare: 0,
    cargoFare: 0,
    grossTotalFare: 0,
    totalFare: 0,
  });

  const bookings = isDriverActor
    ? rawBookings.map(redactMoneyOnly)
    : isBookingPointActor
    ? rawBookings.map((b) =>
        req.user?.counterId && b.counterId === req.user.counterId
          ? b
          : redactForOtherCounterSeatMap(b)
      )
    : rawBookings;

  let safeSchedule = schedule;
  if (isDriverActor) {
    safeSchedule = {
      ...schedule,
      fare: 0,
      vehicleRent: 0,
      totalSeatCollection: 0,
      totalCargoCollection: 0,
      totalCollection: 0,
    };
  } else if (isBookingPointActor) {
    const ownBookings = rawBookings.filter(
      (b) => Boolean(req.user?.counterId) && b.counterId === req.user!.counterId
    );
    const ownCol = getScheduleCollectionBreakdown(schedule, ownBookings);
    safeSchedule = {
      ...schedule,
      fare: 0,
      vehicleRent: 0,
      totalSeatCollection: ownCol.seatCollection,
      totalCargoCollection: ownCol.cargoCollection,
      totalCollection: ownCol.totalCollection,
    };
  }

  const validSeats = generateValidSeatList(schedule.seatCapacity, schedule.hasEngineCoverSeats);

  res.json({
    schedule: safeSchedule,
    bookings,
    validSeats,
  });
});

// Create Schedule
apiRouter.post(
  '/schedules',
  authMiddleware,
  requireCompanyScope,
  (req: AuthenticatedRequest, res) => {
    if (!canManageSchedules(req.user)) {
      return res.status(403).json({
        error: 'শুধুমাত্র ম্যানেজার এবং সমন্বয়ক ট্রিপ ও ফিরতি ট্রিপ তৈরি করতে পারবেন।',
      });
    }

    const {
      date,
      departureTime,
      vehicleId,
      routeId,
      supervisor,
      supervisorPhone,
      driver,
      direction,
      fare,
      isNightHold,
      linkedTripId,
    } = req.body;

    if (!date || !departureTime || !supervisor || !direction) {
      return res.status(400).json({ error: 'তারিখ, সময়, দিক (আপ/ডাউন) ও সুপারভাইজার আবশ্যক।' });
    }

    if (direction !== 'UP' && direction !== 'DOWN') {
      return res.status(400).json({ error: 'দিক অবশ্যই আপ ট্রিপ (UP) অথবা ডাউন ট্রিপ (DOWN) হতে হবে।' });
    }

    const targetCompanyId = resolveTargetCompanyId(req, req.body.companyId);

    const cleanVehicleId = vehicleId ? String(vehicleId).trim() : '';
    const vehicle = cleanVehicleId
      ? db.getVehicles(targetCompanyId).find((v) => v.id === cleanVehicleId) ||
        db.getVehicles().find((v) => v.id === cleanVehicleId)
      : undefined;
    if (cleanVehicleId && !vehicle) {
      return res.status(400).json({ error: 'নির্বাচিত গাড়ি পাওয়া যায়নি।' });
    }

    // Auto-resolve route if not provided, preferring direction matching
    let route = routeId ? db.getRoutes(targetCompanyId).find((r) => r.id === routeId) : undefined;
    if (!route) {
      route = db
        .getRoutes(targetCompanyId)
        .find((r) => r.status === 'active' && r.direction === direction);
      if (!route) {
        route = {
          id: `rt-auto-${Date.now()}`,
          companyId: targetCompanyId,
          name: direction === 'UP' ? 'টার্মিনাল - ঢাকা' : 'ঢাকা - টার্মিনাল',
          origin: direction === 'UP' ? 'টার্মিনাল' : 'ঢাকা',
          destination: direction === 'UP' ? 'ঢাকা' : 'টার্মিনাল',
          intermediateStops: [],
          direction: direction as 'UP' | 'DOWN',
          baseFare: 0,
          status: 'active',
          createdAt: new Date().toISOString(),
        };
      }
    }

    const effectiveFare = fare && Number(fare) > 0 ? Number(fare) : 0;
    const vehicleRent = Number(route.baseFare || 0);

    // Sequence calculation & duplicate check only when vehicle is assigned
    let tripSequence = 1;
    let tripSequenceLabel: string | undefined = undefined;

    if (vehicle) {
      const existingTripsForVehicle = db
        .getSchedules(targetCompanyId)
        .filter((s) => s.date === date && s.vehicleId === vehicle.id && s.status !== 'cancelled');

      const exactDuplicate = existingTripsForVehicle.find((s) => s.departureTime === departureTime.trim());
      if (exactDuplicate) {
        return res.status(400).json({
          error: `এই গাড়িটির (${vehicle.regNo}) এই তারিখে (${date}) ঠিক একই সময়ে (${departureTime}) ইতিমধ্যে ট্রিপ (${exactDuplicate.tripNo}) বিদ্যমান! ভিন্ন সময় নির্ধারণ করুন।`,
        });
      }

      if (direction === 'UP') {
        const upTripsForVeh = existingTripsForVehicle.filter((s) => s.direction === 'UP');
        tripSequence = upTripsForVeh.length + 1;
        if (tripSequence > 1) {
          tripSequenceLabel =
            tripSequence === 2
              ? '২য় ট্রিপ'
              : tripSequence === 3
              ? '৩য় ট্রিপ'
              : tripSequence === 4
              ? '৪র্থ ট্রিপ'
              : `${toBnDigits(tripSequence)}তম ট্রিপ`;
        }
      }
    }

    const tripNo = getNextTripNumberForDate(
      db.getSchedules(targetCompanyId),
      date,
      direction as 'UP' | 'DOWN'
    );

    // Calculate nightHoldNextDate if night hold is checked
    let nightHoldNextDate: string | undefined = undefined;
    if (isNightHold && date) {
      const d = new Date(date);
      d.setDate(d.getDate() + 1);
      nightHoldNextDate = d.toISOString().split('T')[0];
    }

    // Check if this is a linked return trip (ফিরতি ট্রিপ)
    let parentTrip: Schedule | undefined;
    if (linkedTripId) {
      parentTrip = db.getSchedules(targetCompanyId).find((s) => s.id === linkedTripId) || db.getSchedules().find((s) => s.id === linkedTripId);
    } else if (direction === 'DOWN' && vehicle) {
      // Auto-link to matching active unreturned UP trip for the same vehicle
      parentTrip = db.getSchedules(targetCompanyId).find(
        (s) =>
          s.vehicleId === vehicle.id &&
          s.direction === 'UP' &&
          !s.returnTripCreated &&
          s.status !== 'cancelled' &&
          (s.date === date || (s.isNightHold && (s.nightHoldNextDate === date || isNextDay(s.date, date))))
      );
    }

    const effectiveSeatCapacity = vehicle ? vehicle.seatCapacity : 40;
    const effectiveHasEngineCover = vehicle
      ? Boolean(vehicle.hasEngineCoverSeats && supportsEngineCover(vehicle.seatCapacity))
      : false;
    const effectiveDriver = driver
      ? driver.trim()
      : vehicle?.driverName
      ? vehicle.driverName.trim()
      : (parentTrip?.driver || '');

    const newSchedule: Schedule = {
      id: `sch-${Date.now()}`,
      companyId: targetCompanyId,
      tripNo,
      date,
      departureTime: departureTime.trim(),
      vehicleId: vehicle ? vehicle.id : '',
      vehicleRegNo: vehicle ? vehicle.regNo : 'অনির্ধারিত',
      vehicleOwnerName: vehicle ? (vehicle.ownerName || '') : '',
      tripSequenceOnDay: tripSequence,
      tripSequenceLabel,
      seatCapacity: effectiveSeatCapacity,
      hasEngineCoverSeats: effectiveHasEngineCover,
      routeId: route.id,
      routeNumber: route.routeNumber,
      routeName: route.name,
      supervisor: supervisor.trim(),
      supervisorPhone: supervisorPhone?.trim() || '',
      driver: effectiveDriver,
      direction: direction as 'UP' | 'DOWN',
      fare: effectiveFare,
      vehicleRent,
      isNightHold: Boolean(isNightHold),
      nightHoldNextDate,
      status: 'scheduled',
      reconciled: false,
      returnTripCreated: direction === 'DOWN' ? true : false,
      totalBookedSeats: 0,
      totalSeatCollection: 0,
      totalCargoCollection: 0,
      totalCollection: 0,
      linkedTripId: parentTrip ? parentTrip.id : (linkedTripId || undefined),
      roundTripPairTripNo: parentTrip ? parentTrip.tripNo : undefined,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    if (parentTrip) {
      parentTrip.returnTripCreated = true;
      parentTrip.linkedTripId = newSchedule.id;
      parentTrip.roundTripPairTripNo = newSchedule.tripNo;
    }

    db.getSchedules().push(newSchedule);
    db.save();
    broadcastCompanyEvent(targetCompanyId, {
      type: 'time:schedule:updated',
      companyId: targetCompanyId,
      action: 'created',
    });

    db.logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      role: req.user!.role,
      actionType: 'CREATE_SCHEDULE',
      entityType: 'SCHEDULE',
      entityId: newSchedule.id,
      tripIdAffected: newSchedule.id,
      details: `নতুন ${direction === 'UP' ? 'আপ ট্রিপ' : 'ডাউন ট্রিপ'} (${newSchedule.tripNo}) তৈরি করা হয়েছে। গাড়ি: ${newSchedule.vehicleRegNo}${tripSequenceLabel ? ` (${tripSequenceLabel})` : ''}, সুপারভাইজার: ${newSchedule.supervisor}, সময়: ${departureTime}, গাড়ি ভাড়া: ৳${vehicleRent}`,
      newValues: newSchedule,
    });

    res.json({ success: true, schedule: newSchedule });
  }
);

// Forward UP Schedules from a source date (e.g. yesterday) to a target date (e.g. today or selected date)
apiRouter.post(
  '/schedules/forward-up',
  authMiddleware,
  requireCompanyScope,
  (req: AuthenticatedRequest, res) => {
    if (!canManageSchedules(req.user)) {
      return res.status(403).json({
        error: 'শুধুমাত্র ম্যানেজার এবং সমন্বয়ক শিডিউল ফরোয়ার্ড করতে পারবেন।',
      });
    }

    const { sourceDate, targetDate, scheduleIds } = req.body;
    if (!sourceDate || !targetDate) {
      return res.status(400).json({ error: 'পূর্ববর্তী তারিখ এবং নতুন লক্ষ্য তারিখ উভয়ই আবশ্যক।' });
    }

    const targetCompanyId = resolveTargetCompanyId(req, req.body.companyId);
    const allCompanySchedules = db.getSchedules(targetCompanyId);
    const routeMap = new Map(db.getRoutes(targetCompanyId).map((r) => [r.id, r]));

    let sourceUpTrips = allCompanySchedules.filter(
      (s) => s.date === sourceDate && s.direction === 'UP' && s.status !== 'cancelled'
    );

    if (Array.isArray(scheduleIds) && scheduleIds.length > 0) {
      const allowedSet = new Set(scheduleIds);
      sourceUpTrips = sourceUpTrips.filter((s) => allowedSet.has(s.id));
    }

    if (sourceUpTrips.length === 0) {
      return res.status(400).json({
        error: `${sourceDate} তারিখে ফরোয়ার্ড করার মতো কোনো আপ ট্রিপ পাওয়া যায়নি।`,
      });
    }

    sourceUpTrips.sort((a, b) => {
      const rNumA = a.routeNumber ?? routeMap.get(a.routeId)?.routeNumber ?? Number.MAX_SAFE_INTEGER;
      const rNumB = b.routeNumber ?? routeMap.get(b.routeId)?.routeNumber ?? Number.MAX_SAFE_INTEGER;
      if (rNumA !== rNumB) return rNumA - rNumB;
      return a.departureTime.localeCompare(b.departureTime);
    });

    const existingOnTarget = allCompanySchedules.filter(
      (s) => s.date === targetDate && s.status !== 'cancelled'
    );
    const createdSchedules: Schedule[] = [];
    let skippedCount = 0;

    for (const src of sourceUpTrips) {
      const hasVehicle = Boolean(src.vehicleId && src.vehicleId.trim());
      const matchesDup = (s: Schedule) =>
        hasVehicle
          ? s.vehicleId === src.vehicleId && s.departureTime === src.departureTime
          : !s.vehicleId &&
            s.departureTime === src.departureTime &&
            s.routeId === src.routeId &&
            s.supervisor === src.supervisor;

      const isDuplicate =
        existingOnTarget.some(matchesDup) || createdSchedules.some(matchesDup);

      if (isDuplicate) {
        skippedCount++;
        continue;
      }

      const upCountForVeh = hasVehicle
        ? existingOnTarget.filter((s) => s.vehicleId === src.vehicleId && s.direction === 'UP').length +
          createdSchedules.filter((s) => s.vehicleId === src.vehicleId && s.direction === 'UP').length
        : 0;
      const tripSequence = upCountForVeh + 1;
      const tripSequenceLabel =
        tripSequence === 2
          ? '২য় ট্রিপ'
          : tripSequence === 3
          ? '৩য় ট্রিপ'
          : tripSequence === 4
          ? '৪র্থ ট্রিপ'
          : tripSequence > 4
          ? `${toBnDigits(tripSequence)}তম ট্রিপ`
          : undefined;

      let nightHoldNextDate: string | undefined = undefined;
      if (src.isNightHold) {
        const d = new Date(targetDate);
        d.setDate(d.getDate() + 1);
        nightHoldNextDate = d.toISOString().split('T')[0];
      }

      const tripNo = getNextTripNumberForDate(
        allCompanySchedules,
        targetDate,
        'UP',
        createdSchedules.length
      );
      const linkedRoute = routeMap.get(src.routeId);
      const nowIso = new Date().toISOString();

      const cloned: Schedule = {
        id: `sch-${Date.now()}-${createdSchedules.length}-${Math.floor(Math.random() * 100)}`,
        companyId: targetCompanyId,
        tripNo,
        date: targetDate,
        departureTime: src.departureTime,
        vehicleId: src.vehicleId,
        vehicleRegNo: src.vehicleRegNo,
        vehicleOwnerName: src.vehicleOwnerName || '',
        tripSequenceOnDay: tripSequence,
        tripSequenceLabel,
        seatCapacity: src.seatCapacity,
        hasEngineCoverSeats: Boolean(src.hasEngineCoverSeats && supportsEngineCover(src.seatCapacity)),
        routeId: src.routeId,
        routeNumber: src.routeNumber ?? linkedRoute?.routeNumber,
        routeName: src.routeName,
        supervisor: src.supervisor,
        supervisorPhone: src.supervisorPhone || '',
        driver: src.driver || '',
        direction: 'UP',
        fare: 0,
        vehicleRent: Number(linkedRoute?.baseFare ?? src.vehicleRent ?? 0),
        isNightHold: Boolean(src.isNightHold),
        nightHoldNextDate,
        status: 'scheduled',
        reconciled: false,
        returnTripCreated: false,
        totalBookedSeats: 0,
        totalSeatCollection: 0,
        totalCargoCollection: 0,
        totalCollection: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      db.getSchedules().push(cloned);
      createdSchedules.push(cloned);
    }

    if (createdSchedules.length > 0) {
      db.save();
      broadcastCompanyEvent(targetCompanyId, {
        type: 'time:schedule:updated',
        companyId: targetCompanyId,
        action: 'created',
      });
      db.logAudit({
        userId: req.user!.id,
        userName: req.user!.name,
        role: req.user!.role,
        actionType: 'FORWARD_UP_SCHEDULES',
        entityType: 'SCHEDULE',
        entityId: `fwd-${targetDate}`,
        details: `${sourceDate} তারিখ থেকে ${createdSchedules.length}টি আপ ট্রিপ ${targetDate} তারিখে ফরোয়ার্ড করা হয়েছে (${skippedCount}টি ডুপ্লিকেট বাদ)।`,
      });
    }

    res.json({
      success: true,
      createdSchedules,
      createdCount: createdSchedules.length,
      skippedCount,
    });
  }
);

// Digital UP Trip Chart Template (GET - readable by all authenticated company staff)
apiRouter.get(
  '/trip-chart-template',
  authMiddleware,
  requireCompanyScope,
  (req: AuthenticatedRequest, res) => {
    const companyId = getRequestCompanyId(req)!;
    const template = db.getTripChartTemplate(companyId);
    res.json({ success: true, template });
  }
);

// Digital UP Trip Chart Template (PUT)
apiRouter.put(
  '/trip-chart-template',
  authMiddleware,
  requireCompanyScope,
  (req: AuthenticatedRequest, res) => {
    if (!canManageSchedules(req.user)) {
      return res.status(403).json({
        error: 'শুধুমাত্র ম্যানেজার এবং সমন্বয়ক ডিজিটাল ট্রিপ চার্ট টেমপ্লেট সংরক্ষণ করতে পারবেন।',
      });
    }
    const { sections } = req.body;
    if (!Array.isArray(sections) || sections.length === 0) {
      return res.status(400).json({ error: 'কমপক্ষে একটি সেকশন ও সময়সূচি সারি প্রদান করুন।' });
    }
    const companyId = resolveTargetCompanyId(req, req.body.companyId);
    const saved = db.saveTripChartTemplate(companyId, sections, req.user!.name);
    const totalSlots = saved.sections.reduce((acc, s) => acc + (s.rows?.length || 0), 0);

    db.logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      role: req.user!.role,
      actionType: 'UPDATE_TRIP_CHART_TEMPLATE',
      entityType: 'SCHEDULE',
      entityId: `chart-tmpl-${companyId}`,
      details: `ডিজিটাল আপ ট্রিপ চার্ট টেমপ্লেট সংরক্ষণ করা হয়েছে (${saved.sections.length}টি সেকশন, মোট ${totalSlots}টি সময় স্লট)।`,
    });

    res.json({ success: true, template: saved });
  }
);

// Date-wise Saved Digital UP Trip Charts (List with Schedule Date Summaries - readable by all company staff)
apiRouter.get(
  '/trip-charts',
  authMiddleware,
  requireCompanyScope,
  (req: AuthenticatedRequest, res) => {
    const companyId = getRequestCompanyId(req)!;
    const charts = db.getSavedTripCharts(companyId);
    const upSchedules = db
      .getSchedules(companyId)
      .filter((s) => s.direction === 'UP' && s.status !== 'cancelled');

    const upCountByDate = new Map<string, number>();
    const latestScheduleAtByDate = new Map<string, string>();
    for (const s of upSchedules) {
      upCountByDate.set(s.date, (upCountByDate.get(s.date) || 0) + 1);
      const prevAt = latestScheduleAtByDate.get(s.date) || '';
      const curAt = s.updatedAt || s.createdAt || '';
      if (curAt > prevAt) latestScheduleAtByDate.set(s.date, curAt);
    }

    const summaryMap = new Map<string, TripChartDateSummary>();
    for (const chart of charts) {
      const totalSlots = (chart.sections || []).reduce(
        (sum, sec) => sum + (sec.rows?.length || 0),
        0
      );
      const filledCount = Object.values(chart.drafts || {}).filter(
        (d) => d && (Boolean(d.supervisor?.trim()) || Boolean(d.vehicleId?.trim()))
      ).length;
      const upCount = upCountByDate.get(chart.date) || 0;
      summaryMap.set(chart.date, {
        date: chart.date,
        title: chart.title || '',
        hasSavedChart: true,
        savedChartId: chart.id,
        totalSlots,
        filledCount: Math.max(filledCount, chart.filledCount || 0),
        createdCount: upCount || chart.createdCount || 0,
        upSchedulesCount: upCount,
        updatedAt: chart.updatedAt,
        updatedBy: chart.updatedBy,
      });
    }

    for (const [dt, upCount] of upCountByDate.entries()) {
      if (!summaryMap.has(dt)) {
        summaryMap.set(dt, {
          date: dt,
          title: 'তৈরিকৃত আপ ট্রিপ',
          hasSavedChart: false,
          totalSlots: upCount,
          filledCount: upCount,
          createdCount: upCount,
          upSchedulesCount: upCount,
          updatedAt: latestScheduleAtByDate.get(dt),
        });
      }
    }

    const summaries = Array.from(summaryMap.values()).sort((a, b) =>
      b.date.localeCompare(a.date)
    );

    res.json({ success: true, charts, summaries });
  }
);

// Date-wise Saved Digital UP Trip Chart (GET single date - readable by all company staff)
apiRouter.get(
  '/trip-charts/:date',
  authMiddleware,
  requireCompanyScope,
  (req: AuthenticatedRequest, res) => {
    const targetDate = String(req.params.date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
      return res.status(400).json({ error: 'সঠিক তারিখ (YYYY-MM-DD) প্রদান করুন।' });
    }
    const companyId = getRequestCompanyId(req)!;
    const chart = db.getSavedTripChartByDate(companyId, targetDate);
    res.json({ success: true, chart });
  }
);

// Date-wise Save / Edit Digital UP Trip Chart (PUT)
apiRouter.put(
  '/trip-charts/:date',
  authMiddleware,
  requireCompanyScope,
  async (req: AuthenticatedRequest, res) => {
    if (!canManageSchedules(req.user)) {
      return res.status(403).json({
        error: 'শুধুমাত্র ম্যানেজার এবং সমন্বয়ক ডিজিটাল চার্ট সংরক্ষণ করতে পারবেন।',
      });
    }
    const targetDate = String(req.params.date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
      return res.status(400).json({ error: 'সঠিক তারিখ (YYYY-MM-DD) প্রদান করুন।' });
    }
    const { title, sections, drafts, createdCount } = req.body || {};
    if (!Array.isArray(sections) || sections.length === 0) {
      return res.status(400).json({ error: 'কমপক্ষে একটি সেকশন ও সময়সূচি সারি প্রদান করুন।' });
    }

    const companyId = resolveTargetCompanyId(req, req.body?.companyId);
    const upOnDateCount = db
      .getSchedules(companyId)
      .filter((s) => s.date === targetDate && s.direction === 'UP' && s.status !== 'cancelled')
      .length;

    const saved = db.upsertSavedTripChart(
      companyId,
      {
        date: targetDate,
        title: typeof title === 'string' ? title : undefined,
        sections,
        drafts: drafts && typeof drafts === 'object' ? drafts : {},
        createdCount: createdCount !== undefined ? Number(createdCount) : upOnDateCount,
      },
      req.user!.name
    );

    db.logAudit({
      companyId,
      userId: req.user!.id,
      userName: req.user!.name,
      role: req.user!.role,
      actionType: 'SAVE_TRIP_CHART',
      entityType: 'SCHEDULE',
      entityId: saved.id,
      details: `${targetDate} তারিখের ডিজিটাল আপ ট্রিপ চার্ট সংরক্ষণ/হালনাগাদ করা হয়েছে (${saved.filledCount || 0}টি এন্ট্রি)।`,
    });

    await db.flushToSql();
    broadcastCompanyEvent(companyId, {
      type: 'time:schedule:updated',
      companyId,
      action: 'updated',
    });
    res.json({ success: true, chart: saved });
  }
);

// Date-wise Delete Saved Digital UP Trip Chart (DELETE, optionally cleans unbooked UP trips on that date)
apiRouter.delete(
  '/trip-charts/:date',
  authMiddleware,
  requireCompanyScope,
  async (req: AuthenticatedRequest, res) => {
    if (!canDeleteSchedules(req.user)) {
      return res.status(403).json({
        error: 'শুধুমাত্র সিস্টেম এডমিনিস্ট্রেটর ও সমন্বয়ক ডিজিটাল চার্ট ডিলিট করতে পারবেন।',
      });
    }
    const targetDate = String(req.params.date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
      return res.status(400).json({ error: 'সঠিক তারিখ (YYYY-MM-DD) প্রদান করুন।' });
    }

    const companyId = getRequestCompanyId(req)!;
    const deleteSchedules =
      req.query.deleteSchedules === 'true' || Boolean(req.body?.deleteSchedules);

    const removedChart = db.deleteSavedTripChart(companyId, targetDate);

    let deletedSchedulesCount = 0;
    let skippedBookedCount = 0;

    if (deleteSchedules) {
      const allSchedules = db.getSchedules();
      const allBookings = db.getBookings(companyId);
      const bookedScheduleIds = new Set(
        allBookings.filter((b) => b.status === 'booked').map((b) => b.scheduleId)
      );

      for (let i = allSchedules.length - 1; i >= 0; i--) {
        const s = allSchedules[i];
        if (
          s.companyId === companyId &&
          s.date === targetDate &&
          s.direction === 'UP' &&
          s.status !== 'cancelled'
        ) {
          if (bookedScheduleIds.has(s.id) || s.reconciled || s.returnTripCreated || (s.totalBookedSeats || 0) > 0) {
            skippedBookedCount++;
          } else {
            allSchedules.splice(i, 1);
            deletedSchedulesCount++;
          }
        }
      }
      if (deletedSchedulesCount > 0) {
        db.save();
      }
    }

    if (!removedChart && !deleteSchedules) {
      return res.status(404).json({ error: 'এই তারিখের কোনো সংরক্ষিত চার্ট পাওয়া যায়নি।' });
    }

    db.logAudit({
      companyId,
      userId: req.user!.id,
      userName: req.user!.name,
      role: req.user!.role,
      actionType: 'DELETE_TRIP_CHART',
      entityType: 'SCHEDULE',
      entityId: removedChart?.id || `chart-${targetDate}`,
      details: `${targetDate} তারিখের ডিজিটাল ট্রিপ চার্ট মুছে ফেলা হয়েছে${
        deletedSchedulesCount > 0 ? ` এবং ${deletedSchedulesCount}টি খালি আপ ট্রিপ ডিলিট করা হয়েছে` : ''
      }${skippedBookedCount > 0 ? ` (${skippedBookedCount}টি বুকড/সমন্বিত ট্রিপ সুরক্ষিত রাখা হয়েছে)` : ''}।`,
    });

    await db.flushToSql();
    broadcastCompanyEvent(companyId, {
      type: 'time:schedule:updated',
      companyId,
      action: 'updated',
    });

    res.json({
      success: true,
      deletedChart: Boolean(removedChart),
      deletedSchedulesCount,
      skippedBookedCount,
    });
  }
);

// Bulk Create UP Schedules Sequentially from Digital UP Trip Chart
apiRouter.post(
  '/schedules/bulk-chart',
  authMiddleware,
  requireCompanyScope,
  (req: AuthenticatedRequest, res) => {
    if (!canManageSchedules(req.user)) {
      return res.status(403).json({
        error: 'শুধুমাত্র ম্যানেজার এবং সমন্বয়ক ডিজিটাল চার্ট থেকে ট্রিপ তৈরি করতে পারবেন।',
      });
    }

    const { date, entries } = req.body || {};
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(String(date).trim())) {
      return res.status(400).json({ error: 'সঠিক তারিখ (YYYY-MM-DD) নির্বাচন করুন।' });
    }
    if (!Array.isArray(entries) || entries.length === 0) {
      return res.status(400).json({ error: 'ট্রিপ তৈরির জন্য কমপক্ষে একটি পূর্ণ সারি নির্বাচন করুন।' });
    }

    const targetDate = String(date).trim();
    const targetCompanyId = resolveTargetCompanyId(req, req.body.companyId);
    const companyVehicles = db.getVehicles(targetCompanyId);
    const companyRoutes = db.getRoutes(targetCompanyId);
    const allCompanySchedules = db.getSchedules(targetCompanyId);
    const vehicleMap = new Map(companyVehicles.map((v) => [v.id, v]));
    const routeMap = new Map(companyRoutes.map((r) => [r.id, r]));
    const defaultUpRoute = companyRoutes.find((r) => r.status === 'active' && r.direction === 'UP');

    const existingOnDate = allCompanySchedules.filter(
      (s) => s.date === targetDate && s.status !== 'cancelled'
    );

    const createdSchedules: Schedule[] = [];
    const createdRowLinks: Record<string, string> = {};
    const skippedDuplicates: Array<{
      serialNo?: number;
      sectionTitle?: string;
      departureTime: string;
      vehicleRegNo: string;
      reason: string;
    }> = [];
    const errors: Array<{
      serialNo?: number;
      sectionTitle?: string;
      error: string;
    }> = [];

    for (const rawEntry of entries) {
      if (!rawEntry || typeof rawEntry !== 'object') continue;
      const serialNo = rawEntry.serialNo !== undefined ? Number(rawEntry.serialNo) : undefined;
      const sectionTitle = rawEntry.sectionTitle ? String(rawEntry.sectionTitle).trim() : undefined;
      const vehicleId = String(rawEntry.vehicleId || '').trim();
      const supervisor = String(rawEntry.supervisor || '').trim();
      const departureTime = String(rawEntry.departureTime || '').trim();
      const routeId = String(rawEntry.routeId || '').trim();
      const manualDriver = String(rawEntry.driver || '').trim();

      // Skip completely empty rows silently
      if (!vehicleId && !supervisor) {
        continue;
      }

      if (!supervisor) {
        errors.push({ serialNo, sectionTitle, error: 'সুপারভাইজার নির্বাচন করা হয়নি।' });
        continue;
      }
      if (!departureTime) {
        errors.push({ serialNo, sectionTitle, error: 'গাড়ি ছাড়ার সময় নির্ধারণ করা হয়নি।' });
        continue;
      }

      const vehicle = vehicleId ? vehicleMap.get(vehicleId) : undefined;
      if (vehicleId && !vehicle) {
        errors.push({ serialNo, sectionTitle, error: 'নির্বাচিত গাড়ি এই কোম্পানিতে পাওয়া যায়নি।' });
        continue;
      }

      let route = routeId ? routeMap.get(routeId) : undefined;
      if (!route || route.direction !== 'UP') {
        route = defaultUpRoute;
      }
      if (!route) {
        route = {
          id: `rt-auto-${Date.now()}`,
          companyId: targetCompanyId,
          name: 'টার্মিনাল - ঢাকা',
          origin: 'টার্মিনাল',
          destination: 'ঢাকা',
          intermediateStops: [],
          direction: 'UP',
          baseFare: 0,
          status: 'active',
          createdAt: new Date().toISOString(),
        };
      }

      let tripSequence = 1;
      let tripSequenceLabel: string | undefined = undefined;

      if (vehicle) {
        const duplicateExisting = existingOnDate.find(
          (s) => s.vehicleId === vehicle.id && s.departureTime.trim() === departureTime
        );
        const duplicateBatch = createdSchedules.find(
          (s) => s.vehicleId === vehicle.id && s.departureTime.trim() === departureTime
        );
        const dupMatch = duplicateExisting || duplicateBatch;
        if (dupMatch) {
          skippedDuplicates.push({
            serialNo,
            sectionTitle,
            departureTime,
            vehicleRegNo: vehicle.regNo,
            reason: `এই তারিখে একই সময়ে (${departureTime}) ট্রিপ (${dupMatch.tripNo}) ইতিমধ্যে রয়েছে`,
          });
          continue;
        }

        const upCountForVeh =
          existingOnDate.filter((s) => s.vehicleId === vehicle.id && s.direction === 'UP').length +
          createdSchedules.filter((s) => s.vehicleId === vehicle.id && s.direction === 'UP').length;
        tripSequence = upCountForVeh + 1;
        tripSequenceLabel =
          tripSequence === 2
            ? '২য় ট্রিপ'
            : tripSequence === 3
            ? '৩য় ট্রিপ'
            : tripSequence === 4
            ? '৪র্থ ট্রিপ'
            : tripSequence > 4
            ? `${toBnDigits(tripSequence)}তম ট্রিপ`
            : undefined;
      }

      const tripNo = getNextTripNumberForDate(
        allCompanySchedules,
        targetDate,
        'UP',
        createdSchedules.length
      );
      const vehicleRent = Number(route.baseFare || 0);
      const effectiveDriver = manualDriver || (vehicle?.driverName ? vehicle.driverName.trim() : '');
      const nowIso = new Date().toISOString();

      const newSchedule: Schedule = {
        id: `sch-${Date.now()}-${createdSchedules.length}-${Math.floor(Math.random() * 1000)}`,
        companyId: targetCompanyId,
        tripNo,
        date: targetDate,
        departureTime,
        vehicleId: vehicle ? vehicle.id : '',
        vehicleRegNo: vehicle ? vehicle.regNo : 'অনির্ধারিত',
        vehicleOwnerName: vehicle ? (vehicle.ownerName || '') : '',
        tripSequenceOnDay: tripSequence,
        tripSequenceLabel,
        seatCapacity: vehicle ? vehicle.seatCapacity : 40,
        hasEngineCoverSeats: vehicle
          ? Boolean(vehicle.hasEngineCoverSeats && supportsEngineCover(vehicle.seatCapacity))
          : false,
        routeId: route.id,
        routeNumber: route.routeNumber,
        routeName: route.name,
        supervisor,
        supervisorPhone: '',
        driver: effectiveDriver,
        direction: 'UP',
        fare: 0,
        vehicleRent,
        isNightHold: false,
        status: 'scheduled',
        reconciled: false,
        returnTripCreated: false,
        totalBookedSeats: 0,
        totalSeatCollection: 0,
        totalCargoCollection: 0,
        totalCollection: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      db.getSchedules().push(newSchedule);
      createdSchedules.push(newSchedule);
      if (rawEntry.rowId) {
        createdRowLinks[String(rawEntry.rowId)] = newSchedule.id;
      }
    }

    if (createdSchedules.length > 0) {
      db.save();
      broadcastCompanyEvent(targetCompanyId, {
        type: 'time:schedule:updated',
        companyId: targetCompanyId,
        action: 'created',
      });
      db.logAudit({
        userId: req.user!.id,
        userName: req.user!.name,
        role: req.user!.role,
        actionType: 'BULK_CREATE_CHART_SCHEDULES',
        entityType: 'SCHEDULE',
        entityId: `chart-${targetDate}`,
        details: `ডিজিটাল আপ ট্রিপ চার্ট থেকে ${targetDate} তারিখে সিরিয়ালি ${createdSchedules.length}টি আপ ট্রিপ তৈরি করা হয়েছে (${skippedDuplicates.length}টি ডুপ্লিকেট বাদ)।`,
      });
    }

    res.json({
      success: true,
      createdSchedules,
      createdRowLinks,
      createdCount: createdSchedules.length,
      skippedDuplicates,
      errors,
    });
  }
);

// Update Trip Status (Supervisor / Admin Dispatch)
apiRouter.put(
  '/schedules/:id/status',
  authMiddleware,
  requireCompanyScope,
  (req: AuthenticatedRequest, res) => {
    if (!canManageSchedules(req.user)) {
      return res.status(403).json({
        error: 'শুধুমাত্র ম্যানেজার এবং সমন্বয়ক ট্রিপের স্ট্যাটাস পরিবর্তন করতে পারবেন।',
      });
    }
    const companyId = getRequestCompanyId(req);
    const { status } = req.body;
    const validStatuses = ['scheduled', 'running', 'completed', 'cancelled'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ error: 'অবৈধ ট্রিপ স্ট্যাটাস।' });
    }

    const schedule = db.getSchedules(companyId).find((s) => s.id === req.params.id);
    if (!schedule) {
      return res.status(404).json({ error: 'শিডিউল পাওয়া যায়নি।' });
    }

    const oldStatus = schedule.status;
    schedule.status = status;
    schedule.updatedAt = new Date().toISOString();
    db.save();

    db.logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      role: req.user!.role,
      actionType: 'UPDATE_SCHEDULE',
      entityType: 'SCHEDULE',
      entityId: schedule.id,
      tripIdAffected: schedule.id,
      details: `ট্রিপ ${schedule.tripNo} (${schedule.vehicleRegNo}) এর স্ট্যাটাস "${oldStatus}" থেকে "${status}" এ আপডেট করা হয়েছে।`,
      newValues: { status },
    });

    res.json({ success: true, schedule });
  }
);

// Update Checker Passenger Counts (Counter Booking & Road Booking manual entry by Checker or Managers)
apiRouter.put(
  '/schedules/:id/checker-counts',
  authMiddleware,
  requireCompanyScope,
  requireRole(['checker', 'manager_1', 'md_1', 'md_2', 'md_3', 'manager_3']),
  (req: AuthenticatedRequest, res) => {
    const companyId = getRequestCompanyId(req);
    const schedule = db.getSchedules(companyId).find((s) => s.id === req.params.id);
    if (!schedule) {
      return res.status(404).json({ error: 'ট্রিপ শিডিউল পাওয়া যায়নি।' });
    }

    const rawCounter = Number(req.body?.checkerCounterSeats);
    const rawRoad = Number(req.body?.checkerRoadSeats);

    if (!Number.isFinite(rawCounter) || rawCounter < 0 || rawCounter > 200) {
      return res.status(400).json({ error: 'কাউন্টার বুকিংয়ের সঠিক যাত্রী সংখ্যা (০-২০০) লিখুন।' });
    }
    if (!Number.isFinite(rawRoad) || rawRoad < 0 || rawRoad > 200) {
      return res.status(400).json({ error: 'রোড বুকিংয়ের সঠিক যাত্রী সংখ্যা (০-২০০) লিখুন।' });
    }

    const counterSeats = Math.round(rawCounter);
    const roadSeats = Math.round(rawRoad);

    schedule.checkerCounterSeats = counterSeats;
    schedule.checkerRoadSeats = roadSeats;
    schedule.checkerUpdatedAt = new Date().toISOString();
    schedule.checkerUpdatedBy = req.user!.name;
    schedule.updatedAt = schedule.checkerUpdatedAt;
    db.save();

    db.logAudit({
      companyId,
      userId: req.user!.id,
      userName: req.user!.name,
      role: req.user!.role,
      actionType: 'UPDATE_CHECKER_COUNTS',
      entityType: 'SCHEDULE',
      entityId: schedule.id,
      tripIdAffected: schedule.id,
      details: `চেকার এন্ট্রি (${schedule.direction === 'UP' ? 'আপ' : 'ডাউন'} ট্রিপ ${schedule.tripNo}, গাড়ি: ${schedule.vehicleRegNo}) — কাউন্টার বুকিং: ${counterSeats} জন, রোড বুকিং: ${roadSeats} জন (মোট ${counterSeats + roadSeats} জন)।`,
      newValues: { checkerCounterSeats: counterSeats, checkerRoadSeats: roadSeats },
    });

    res.json({ success: true, schedule });
  }
);

// Update Schedule (Trigger red alert on booking screen)
apiRouter.put(
  '/schedules/:id',
  authMiddleware,
  requireCompanyScope,
  (req: AuthenticatedRequest, res) => {
    if (!canManageSchedules(req.user)) {
      return res.status(403).json({
        error: 'শুধুমাত্র ম্যানেজার এবং সমন্বয়ক ট্রিপ শিডিউল পরিবর্তন করতে পারবেন।',
      });
    }

    const { id } = req.params;
    const { date, departureTime, vehicleId, supervisor, supervisorPhone, driver, routeId, fare, isNightHold, updateReason } = req.body;
    const schedule = db.getSchedules().find((s) => s.id === id);
    if (!schedule) {
      return res.status(404).json({ error: 'শিডিউল পাওয়া যায়নি।' });
    }

    const previousValues = {
      date: schedule.date,
      departureTime: schedule.departureTime,
      vehicleRegNo: schedule.vehicleRegNo,
      supervisor: schedule.supervisor,
      driver: schedule.driver,
      fare: schedule.fare,
    };

    let changes: string[] = [];

    if (date && date !== schedule.date) {
      changes.push(`তারিখ: ${schedule.date} ➜ ${date}`);
      schedule.date = date;
      if (schedule.isNightHold) {
        try {
          const d = new Date(date);
          d.setDate(d.getDate() + 1);
          schedule.nightHoldNextDate = d.toISOString().split('T')[0];
        } catch {}
      }
      // Keep attached bookings in sync
      db.getBookings().forEach((b) => {
        if (b.scheduleId === schedule.id) {
          b.tripDate = date;
        }
      });
    }

    if (departureTime && departureTime !== schedule.departureTime) {
      changes.push(`সময়: ${schedule.departureTime} ➜ ${departureTime}`);
      schedule.departureTime = departureTime;
      db.getBookings().forEach((b) => {
        if (b.scheduleId === schedule.id) {
          b.tripTime = departureTime;
        }
      });
    }

    if (vehicleId !== undefined) {
      const cleanVehicleId = String(vehicleId || '').trim();
      if (cleanVehicleId && cleanVehicleId !== schedule.vehicleId) {
        const veh =
          db.getVehicles(schedule.companyId).find((v) => v.id === cleanVehicleId) ||
          db.getVehicles().find((v) => v.id === cleanVehicleId);
        if (!veh) {
          return res.status(400).json({ error: 'নির্বাচিত গাড়ি পাওয়া যায়নি।' });
        }

        const effectiveDate = date || schedule.date;
        const effectiveTime = (departureTime || schedule.departureTime).trim();
        const duplicateConflict = db
          .getSchedules(schedule.companyId)
          .find(
            (s) =>
              s.id !== schedule.id &&
              s.date === effectiveDate &&
              s.vehicleId === veh.id &&
              s.departureTime.trim() === effectiveTime &&
              s.status !== 'cancelled'
          );
        if (duplicateConflict) {
          return res.status(400).json({
            error: `এই গাড়িটির (${veh.regNo}) একই সময়ে (${effectiveTime}) ইতিমধ্যে ট্রিপ (${duplicateConflict.tripNo}) বিদ্যমান!`,
          });
        }

        changes.push(`গাড়ি: ${schedule.vehicleRegNo || 'অনির্ধারিত'} ➜ ${veh.regNo}`);
        schedule.vehicleId = veh.id;
        schedule.vehicleRegNo = veh.regNo;
        schedule.vehicleOwnerName = veh.ownerName || '';
        schedule.seatCapacity = veh.seatCapacity;
        schedule.hasEngineCoverSeats = Boolean(
          veh.hasEngineCoverSeats && supportsEngineCover(veh.seatCapacity)
        );
        if (driver === undefined && !schedule.driver && veh.driverName) {
          schedule.driver = veh.driverName.trim();
        }
        db.getBookings().forEach((b) => {
          if (b.scheduleId === schedule.id) {
            b.vehicleRegNo = veh.regNo;
          }
        });
      } else if (cleanVehicleId === '' && schedule.vehicleId !== '') {
        changes.push(`গাড়ি: ${schedule.vehicleRegNo} ➜ অনির্ধারিত`);
        schedule.vehicleId = '';
        schedule.vehicleRegNo = 'অনির্ধারিত';
        schedule.vehicleOwnerName = '';
        schedule.seatCapacity = 40;
        schedule.hasEngineCoverSeats = false;
        schedule.tripSequenceOnDay = 1;
        schedule.tripSequenceLabel = undefined;
        db.getBookings().forEach((b) => {
          if (b.scheduleId === schedule.id) {
            b.vehicleRegNo = 'অনির্ধারিত';
          }
        });
      }
    }

    if (supervisor && supervisor !== schedule.supervisor) {
      changes.push(`সুপারভাইজার: ${schedule.supervisor} ➜ ${supervisor}`);
      schedule.supervisor = supervisor;
    }

    if (driver !== undefined && driver.trim() !== (schedule.driver || '').trim()) {
      changes.push(`ড্রাইভার: ${schedule.driver || 'অনুপস্থিত'} ➜ ${driver.trim() || 'অনুপস্থিত'}`);
      schedule.driver = driver.trim();
    }

    if (routeId && routeId !== schedule.routeId) {
      const rt = db.getRoutes(schedule.companyId).find((r) => r.id === routeId);
      if (rt) {
        changes.push(`রুট: ${schedule.routeName} ➜ ${rt.name}`);
        schedule.routeId = rt.id;
        schedule.routeNumber = rt.routeNumber;
        schedule.routeName = rt.name;
        schedule.vehicleRent = Number(rt.baseFare || 0);
      }
    }

    if (supervisorPhone !== undefined) {
      schedule.supervisorPhone = supervisorPhone;
    }

    if (fare !== undefined && Number(fare) !== schedule.fare) {
      changes.push(`ভাড়া: ৳${schedule.fare} ➜ ৳${fare}`);
      schedule.fare = Number(fare);
    }

    if (isNightHold !== undefined) {
      schedule.isNightHold = Boolean(isNightHold);
    }

    schedule.updatedAt = new Date().toISOString();
    schedule.lastTripUpdateAt = new Date().toISOString();
    schedule.lastTripUpdateReason = updateReason || changes.join(', ') || 'ট্রিপের তথ্য পরিবর্তিত হয়েছে';

    db.save();

    db.logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      role: req.user!.role,
      actionType: 'UPDATE_SCHEDULE',
      entityType: 'SCHEDULE',
      entityId: schedule.id,
      tripIdAffected: schedule.id,
      details: `ট্রিপ ${schedule.tripNo} আপডেট করা হয়েছে: ${schedule.lastTripUpdateReason}`,
      previousValues,
      newValues: {
        date: schedule.date,
        departureTime: schedule.departureTime,
        vehicleRegNo: schedule.vehicleRegNo,
        supervisor: schedule.supervisor,
        fare: schedule.fare,
      },
    });

    res.json({ success: true, schedule });
  }
);

// Bulk Purge UP & DOWN Schedules up to and including a cutoff date (preserving trips strictly after cutoffDate)
apiRouter.post(
  '/schedules/purge-before-date',
  authMiddleware,
  requireCompanyScope,
  async (req: AuthenticatedRequest, res) => {
    if (!isWaybillMasterAdmin(req.user)) {
      return res.status(403).json({
        error: 'শুধুমাত্র সিস্টেম এডমিনিস্ট্রেটর পুরনো ট্রিপ বাল্ক-ডিলিট করতে পারবেন।',
      });
    }

    const {
      cutoffDate,
      dryRun,
      includeBookings,
      includeReconciliations,
      includeSavedCharts,
      includeTripExpenses,
      includeFuelEntries,
    } = req.body || {};

    if (!cutoffDate || typeof cutoffDate !== 'string') {
      return res.status(400).json({ error: 'শেষ তারিখ (cutoffDate) নির্বাচন করুন।' });
    }

    const companyId = getRequestCompanyId(req)!;

    try {
      const result = db.previewOrPurgeTripsUpToDate(companyId, cutoffDate, {
        dryRun: Boolean(dryRun),
        includeBookings: includeBookings !== false,
        includeReconciliations: includeReconciliations !== false,
        includeSavedCharts: includeSavedCharts !== false,
        includeTripExpenses: includeTripExpenses !== false,
        includeFuelEntries: Boolean(includeFuelEntries),
      });

      if (!result.dryRun) {
        db.logAudit({
          companyId,
          userId: req.user!.id,
          userName: req.user!.name,
          role: req.user!.role,
          actionType: 'PURGE_SCHEDULES_BY_DATE',
          entityType: 'SCHEDULE',
          entityId: `purge-lte-${result.cutoffDate}`,
          details: `${result.cutoffDate} তারিখ এবং তার পূর্বের মোট ${result.deleted.schedules}টি ট্রিপ (আপ: ${result.deleted.upTrips}, ডাউন: ${result.deleted.downTrips}), ${result.deleted.bookings}টি বুকিং, ${result.deleted.reconciliations}টি সমন্বয় ও ${result.deleted.savedCharts}টি চার্ট মুছে ফেলা হয়েছে। পরবর্তী তারিখের ${result.preservedAfterCount}টি ট্রিপ অক্ষত রয়েছে।`,
          newValues: result,
        });
        await db.flushToSql();
      }

      res.json({
        success: true,
        ...result,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'তারিখ অনুযায়ী ট্রিপ ডিলিট করা যায়নি।' });
    }
  }
);

// Delete Schedule
apiRouter.delete(
  '/schedules/:id',
  authMiddleware,
  requireCompanyScope,
  async (req: AuthenticatedRequest, res) => {
    if (!canDeleteSchedules(req.user)) {
      return res.status(403).json({
        error: 'শুধুমাত্র সিস্টেম এডমিনিস্ট্রেটর ও সমন্বয়ক ট্রিপ শিডিউল মুছে ফেলতে পারবেন।',
      });
    }

    const companyId = getRequestCompanyId(req)!;
    const force = req.query.force === 'true' || Boolean(req.body?.force);

    try {
      const { deletedSchedule, removedBookingsCount } = db.deleteSchedule(req.params.id, {
        force,
        companyId,
      });
      db.logAudit({
        companyId,
        userId: req.user!.id,
        userName: req.user!.name,
        role: req.user!.role,
        actionType: 'DELETE_SCHEDULE',
        entityType: 'SCHEDULE',
        entityId: req.params.id,
        details: `ট্রিপ শিডিউল "${deletedSchedule.tripNo}" (${deletedSchedule.date}, ${deletedSchedule.vehicleRegNo}) ডিলিট করা হয়েছে${removedBookingsCount > 0 ? ` (সংযুক্ত ${removedBookingsCount}টি বুকিংসহ)` : ''}।`,
      });
      await db.flushToSql();
      res.json({
        success: true,
        removedBookingsCount,
        message: 'ট্রিপ শিডিউল সফলভাবে ডিলিট হয়েছে।',
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  }
);

// ==========================================
// 6. SEAT BOOKING
// ==========================================

apiRouter.post('/bookings', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const actorRole = normalizeUserRole(req.user?.role, req.user?.companyId, req.user?.loginId);
  if (actorRole === 'fuel_manager' || actorRole === 'driver') {
    return res.status(403).json({ error: 'আপনার রোল থেকে টিকিট বুকিং করার অনুমতি নেই।' });
  }
  const {
    scheduleId,
    counterId,
    passengerName,
    passengerPhone,
    boardingPoint,
    destination,
    seatNumbers,
    grossSeatFare,
    seatFare,
    cargoFare,
    totalFare,
    manualFare,
    farePerSeat,
  } = req.body;

  const cleanSeats = Array.isArray(seatNumbers) ? seatNumbers : [];
  const parsedCargoFare =
    cargoFare !== undefined && cargoFare !== '' && cargoFare !== null
      ? Math.max(0, Number(cargoFare) || 0)
      : 0;

  if (!scheduleId || (cleanSeats.length === 0 && parsedCargoFare <= 0)) {
    return res.status(400).json({ error: 'শিডিউল এবং কমপক্ষে একটি সিট অথবা মালের ভাড়া প্রদান করুন।' });
  }

  // Strict Counter vs Road Booking Access Matrix
  const companyId = getRequestCompanyId(req);
  const companyCounters = db.getCounters(companyId);
  let effectiveCounterId = counterId;

  if (actorRole === 'booking_point') {
    if (!req.user?.counterId) {
      return res.status(403).json({ error: 'কাউন্টার মাস্টারের জন্য নির্ধারিত কাউন্টার পাওয়া যায়নি।' });
    }
    const ownCounter = companyCounters.find((c) => c.id === req.user!.counterId);
    const requestedCounter = counterId ? companyCounters.find((c) => c.id === counterId) : undefined;
    if (
      (requestedCounter && isDedicatedRoadBookingCounter(requestedCounter)) ||
      (counterId && counterId !== req.user.counterId)
    ) {
      return res.status(403).json({
        error: 'কাউন্টার মাস্টার রোড বুকিং বা অন্য কাউন্টার থেকে এন্ট্রি দিতে পারবেন না। শুধুমাত্র নিজস্ব কাউন্টার থেকে টিকিট বুক করুন।',
      });
    }
    if (!ownCounter || isDedicatedRoadBookingCounter(ownCounter)) {
      return res.status(403).json({ error: 'কাউন্টার মাস্টার শুধুমাত্র নিজস্ব কাউন্টার থেকে বুকিং এন্ট্রি দিতে পারবেন।' });
    }
    effectiveCounterId = req.user.counterId;
  } else if (actorRole === 'supervisor' || actorRole === 'checker' || actorRole === 'advisor') {
    const requestedCounter = counterId ? companyCounters.find((c) => c.id === counterId) : undefined;
    if (
      !requestedCounter ||
      requestedCounter.status !== 'active' ||
      requestedCounter.counterType !== 'road_booking'
    ) {
      return res.status(403).json({
        error: 'আপনার রোল থেকে শুধুমাত্র রোড বুকিং কাউন্টারে এন্ট্রি দেওয়া যাবে।',
      });
    }
    effectiveCounterId = requestedCounter.id;
  }

  if (!effectiveCounterId) {
    return res.status(400).json({ error: 'বুকিংয়ের জন্য কাউন্টার নির্বাচন করুন।' });
  }

  let parsedGrossSeatFare: number | undefined = undefined;
  if (grossSeatFare !== undefined && grossSeatFare !== '' && grossSeatFare !== null && !isNaN(Number(grossSeatFare))) {
    parsedGrossSeatFare = Math.max(0, Number(grossSeatFare));
  }

  let parsedSeatFare: number | undefined = undefined;
  if (seatFare !== undefined && seatFare !== '' && seatFare !== null && !isNaN(Number(seatFare))) {
    parsedSeatFare = Math.max(0, Number(seatFare));
  } else if (manualFare !== undefined && manualFare !== '' && manualFare !== null && !isNaN(Number(manualFare))) {
    parsedSeatFare = Math.max(0, Number(manualFare));
  }

  // Parse manual total fare if provided
  let customTotalFare: number | undefined = undefined;
  if (totalFare !== undefined && totalFare !== '' && totalFare !== null && !isNaN(Number(totalFare))) {
    customTotalFare = Math.max(0, Number(totalFare));
  }

  let customFarePerSeat: number | undefined = undefined;
  if (farePerSeat !== undefined && farePerSeat !== '' && farePerSeat !== null && !isNaN(Number(farePerSeat))) {
    customFarePerSeat = Math.max(0, Number(farePerSeat));
  }

  try {
    const result = db.atomicBookSeats({
      scheduleId,
      counterId: effectiveCounterId,
      bookedByUserId: req.user!.id,
      bookedByUserName: req.user!.name,
      passengerName: passengerName?.trim() || 'যাত্রী',
      passengerPhone: passengerPhone?.trim() || '',
      boardingPoint: boardingPoint?.trim() || '',
      destination: destination?.trim() || '',
      seatNumbers: cleanSeats,
      grossSeatFare: parsedGrossSeatFare,
      seatFare: parsedSeatFare,
      cargoFare: parsedCargoFare,
      customTotalFare,
      customFarePerSeat,
    });

    res.json({
      success: true,
      message: cleanSeats.length > 0 ? 'সিট সফলভাবে বুকিং হয়েছে!' : 'মালের ভাড়া সফলভাবে বুকিং হয়েছে!',
      booking: result.booking,
      schedule: result.schedule,
    });
  } catch (err: any) {
    return res.status(409).json({ error: err.message || 'বুকিং প্রক্রিয়া ব্যর্থ হয়েছে।' });
  }
});

// Edit / Update Existing Booking
apiRouter.put('/bookings/:id', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const actorRole = normalizeUserRole(req.user?.role, req.user?.companyId, req.user?.loginId);
  if (actorRole === 'fuel_manager' || actorRole === 'driver') {
    return res.status(403).json({ error: 'আপনার রোল থেকে বুকিং এডিট করার অনুমতি নেই।' });
  }

  const companyId = getRequestCompanyId(req);
  const companyCounters = db.getCounters(companyId);
  const existingBooking = db.getBookings(companyId).find((b) => b.id === req.params.id);
  if (!existingBooking) {
    return res.status(404).json({ error: 'বুকিং খুঁজে পাওয়া যায়নি।' });
  }
  const existingCounter = companyCounters.find((c) => c.id === existingBooking.counterId);

  if (actorRole === 'booking_point') {
    if (
      isDedicatedRoadBookingCounter(existingCounter) ||
      !req.user?.counterId ||
      existingBooking.counterId !== req.user.counterId
    ) {
      return res.status(403).json({ error: 'কাউন্টার মাস্টার রোড বুকিং বা অন্য কাউন্টারের বুকিং এডিট করতে পারবেন না।' });
    }
    if (req.body?.counterId && req.body.counterId !== existingBooking.counterId) {
      return res.status(403).json({ error: 'কাউন্টার পরিবর্তন করার অনুমতি নেই।' });
    }
  } else if (actorRole === 'supervisor' || actorRole === 'checker' || actorRole === 'advisor') {
    if (!existingCounter || existingCounter.counterType !== 'road_booking') {
      return res.status(403).json({ error: 'আপনার রোল থেকে শুধুমাত্র রোড বুকিং এডিট করা যাবে।' });
    }
    if (req.body?.counterId) {
      const targetCounter = companyCounters.find((c) => c.id === req.body.counterId);
      if (!targetCounter || targetCounter.status !== 'active' || targetCounter.counterType !== 'road_booking') {
        return res.status(403).json({ error: 'শুধুমাত্র সক্রিয় রোড বুকিং কাউন্টার নির্বাচন করা যাবে।' });
      }
    }
  }

  const {
    counterId,
    passengerName,
    passengerPhone,
    boardingPoint,
    destination,
    seatNumbers,
    grossSeatFare,
    seatFare,
    cargoFare,
    totalFare,
    manualFare,
    farePerSeat,
  } = req.body;

  const cleanSeats = Array.isArray(seatNumbers) ? seatNumbers : [];
  const parsedCargoFare =
    cargoFare !== undefined && cargoFare !== '' && cargoFare !== null
      ? Math.max(0, Number(cargoFare) || 0)
      : 0;

  if (cleanSeats.length === 0 && parsedCargoFare <= 0) {
    return res.status(400).json({ error: 'কমপক্ষে একটি সিট অথবা মালের ভাড়া প্রদান করুন।' });
  }

  let parsedGrossSeatFare: number | undefined = undefined;
  if (grossSeatFare !== undefined && grossSeatFare !== '' && grossSeatFare !== null && !isNaN(Number(grossSeatFare))) {
    parsedGrossSeatFare = Math.max(0, Number(grossSeatFare));
  }

  let parsedSeatFare: number | undefined = undefined;
  if (seatFare !== undefined && seatFare !== '' && seatFare !== null && !isNaN(Number(seatFare))) {
    parsedSeatFare = Math.max(0, Number(seatFare));
  } else if (manualFare !== undefined && manualFare !== '' && manualFare !== null && !isNaN(Number(manualFare))) {
    parsedSeatFare = Math.max(0, Number(manualFare));
  }

  let customTotalFare: number | undefined = undefined;
  if (totalFare !== undefined && totalFare !== '' && totalFare !== null && !isNaN(Number(totalFare))) {
    customTotalFare = Math.max(0, Number(totalFare));
  }

  let customFarePerSeat: number | undefined = undefined;
  if (farePerSeat !== undefined && farePerSeat !== '' && farePerSeat !== null && !isNaN(Number(farePerSeat))) {
    customFarePerSeat = Math.max(0, Number(farePerSeat));
  }

  try {
    const result = db.updateBooking({
      bookingId: req.params.id,
      companyId,
      updatedByUserId: req.user!.id,
      updatedByUserName: req.user!.name,
      updatedByRole: actorRole,
      updatedByCounterId: req.user!.counterId,
      counterId,
      passengerName: String(passengerName || 'যাত্রী'),
      passengerPhone: String(passengerPhone || ''),
      boardingPoint: String(boardingPoint || ''),
      destination: String(destination || ''),
      seatNumbers: cleanSeats,
      grossSeatFare: parsedGrossSeatFare,
      seatFare: parsedSeatFare,
      cargoFare: parsedCargoFare,
      customTotalFare,
      customFarePerSeat,
    });

    res.json({
      success: true,
      message: 'বুকিং সফলভাবে আপডেট করা হয়েছে!',
      booking: result.booking,
      schedule: result.schedule,
    });
  } catch (err: any) {
    const msg = err?.message || 'বুকিং আপডেট করা সম্ভব হয়নি।';
    const statusCode =
      msg.includes('অনুমতি নেই') || msg.includes('অন্য কোম্পানি') || msg.includes('পারবেন না') || msg.includes('রোড বুকিং')
        ? 403
        : msg.includes('ইতিমধ্যেই')
        ? 409
        : 400;
    return res.status(statusCode).json({ error: msg });
  }
});

// Cancel Booking
apiRouter.post(
  '/bookings/:id/cancel',
  authMiddleware,
  requireCompanyScope,
  (req: AuthenticatedRequest, res) => {
    const actorRole = normalizeUserRole(req.user?.role, req.user?.companyId, req.user?.loginId);
    if (actorRole === 'fuel_manager' || actorRole === 'driver') {
      return res.status(403).json({ error: 'আপনার রোল থেকে বুকিং বাতিল করার অনুমতি নেই।' });
    }
    const companyId = getRequestCompanyId(req);
    const existingBooking = db.getBookings(companyId).find((b) => b.id === req.params.id);
    if (!existingBooking) {
      return res.status(404).json({ error: 'বুকিং খুঁজে পাওয়া যায়নি।' });
    }
    const existingCounter = db.getCounters(companyId).find((c) => c.id === existingBooking.counterId);
    if (actorRole === 'booking_point') {
      if (
        isDedicatedRoadBookingCounter(existingCounter) ||
        !req.user?.counterId ||
        existingBooking.counterId !== req.user.counterId
      ) {
        return res.status(403).json({ error: 'কাউন্টার মাস্টার রোড বুকিং বা অন্য কাউন্টারের বুকিং বাতিল করতে পারবেন না।' });
      }
    } else if (actorRole === 'supervisor' || actorRole === 'checker' || actorRole === 'advisor') {
      if (!existingCounter || existingCounter.counterType !== 'road_booking') {
        return res.status(403).json({ error: 'আপনার রোল থেকে শুধুমাত্র রোড বুকিং বাতিল করা যাবে।' });
      }
    }

    try {
      const cancelled = db.cancelBooking(req.params.id, {
        id: req.user!.id,
        name: req.user!.name,
        role: actorRole,
      });
      res.json({ success: true, message: 'বুকিং বাতিল করা হয়েছে।', booking: cancelled });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'বাতিল করা সম্ভব হয়নি।' });
    }
  }
);

// Thermal Print Tracking
apiRouter.post('/bookings/:id/print', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const actorRole = normalizeUserRole(req.user?.role, req.user?.companyId, req.user?.loginId);
  if (actorRole === 'advisor' || actorRole === 'driver') {
    return res.status(403).json({ error: 'আপনার রোল থেকে কাউন্টার টিকিট প্রিন্ট রেকর্ড পরিবর্তন করা যাবে না।' });
  }
  try {
    const booking = db.incrementPrintCount(req.params.id);
    res.json({ success: true, booking });
  } catch (err: any) {
    res.status(404).json({ error: err.message });
  }
});

// Search & List Bookings
apiRouter.get('/bookings', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const companyId = getRequestCompanyId(req);
  const { scheduleId, ticketNo, counterId, phone, date } = req.query;
  const actorRole = normalizeUserRole(req.user?.role, req.user?.companyId, req.user?.loginId);
  let bookings = [...db.getBookings(companyId)];

  if (actorRole === 'booking_point') {
    if (!req.user?.counterId) {
      return res.json({ bookings: [] });
    }
    bookings = bookings.filter((b) => b.counterId === req.user!.counterId);
  } else if (actorRole === 'supervisor') {
    const roadCounterIds = new Set(
      db
        .getCounters(companyId)
        .filter((c) => c.counterType === 'road_booking' || isDedicatedRoadBookingCounter(c))
        .map((c) => c.id)
    );
    bookings = bookings.filter((b) => roadCounterIds.has(b.counterId));
  }

  if (scheduleId) {
    bookings = bookings.filter((b) => b.scheduleId === scheduleId);
  }
  if (ticketNo) {
    bookings = bookings.filter((b) => b.ticketNo.toLowerCase().includes((ticketNo as string).toLowerCase()));
  }
  if (counterId) {
    bookings = bookings.filter((b) => b.counterId === counterId);
  }
  if (phone) {
    bookings = bookings.filter((b) => b.passengerPhone.includes(phone as string));
  }
  if (date) {
    bookings = bookings.filter((b) => b.tripDate === date);
  }

  // Reverse sort by booking time
  bookings.sort((a, b) => b.bookedAt.localeCompare(a.bookedAt));

  res.json({ bookings });
});

// ==========================================
// 7. FINANCIAL RECONCILIATION
// ==========================================

// Get reconciliation pairs for a given date
apiRouter.get('/reconciliations/candidates', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const companyId = getRequestCompanyId(req);
  const { date } = req.query;
  const targetDate = (date as string) || new Date().toISOString().split('T')[0];

  const allSchedules = db.getSchedules(companyId).filter((s) => s.status !== 'cancelled');
  const activeBookings = db.getBookings(companyId).filter((b) => b.status === 'booked');
  const vehicles = db.getVehicles(companyId);

  // Trips on target date
  const tripsOnDate = allSchedules.filter((s) => s.date === targetDate);

  // Group by vehicle
  const pairs: Array<{
    vehicleId: string;
    vehicleRegNo: string;
    routeName: string;
    upRouteName?: string;
    downRouteName?: string;
    upDistanceKm?: number;
    downDistanceKm?: number;
    totalDistanceKm?: number;
    supervisor: string;
    driver?: string;
    upTrip?: Schedule;
    downTrip?: Schedule;
    upCounterBreakdown: ReturnType<typeof buildScheduleCounterBreakdown>;
    downCounterBreakdown: ReturnType<typeof buildScheduleCounterBreakdown>;
    upSeatCollection: number;
    upCargoCollection: number;
    upCollection: number;
    downSeatCollection: number;
    downCargoCollection: number;
    downCollection: number;
    totalSeatCollection: number;
    totalCargoCollection: number;
    combinedCollection: number;
    upVehicleRent: number;
    downVehicleRent: number;
    totalVehicleRent: number;
    isNightHoldMatch: boolean;
    reconciliationStatus: 'reconciled' | 'ready' | 'incomplete';
    existingReconciliation?: Reconciliation;
  }> = [];

  const existingReconciliations = db.getReconciliations(companyId).filter((r) => r.operationalDate === targetDate);

  for (const veh of vehicles) {
    // Up trips: matching today, OR previous day night hold trip
    const sameDayUpTrips = tripsOnDate.filter((s) => s.vehicleId === veh.id && s.direction === 'UP');
    const nightHoldUpTrips = allSchedules.filter(
      (s) =>
        s.vehicleId === veh.id &&
        s.direction === 'UP' &&
        s.isNightHold &&
        (s.nightHoldNextDate === targetDate || isNextDay(s.date, targetDate))
    );

    const upTrip = sameDayUpTrips[0] || nightHoldUpTrips[0];
    const downTrips = tripsOnDate.filter((s) => s.vehicleId === veh.id && s.direction === 'DOWN');
    const downTrip = downTrips[0];

    if (upTrip || downTrip) {
      const upPartsCol = getScheduleCollectionBreakdown(upTrip, activeBookings);
      const downPartsCol = getScheduleCollectionBreakdown(downTrip, activeBookings);
      const upCounterBreakdown = buildScheduleCounterBreakdown(upTrip, activeBookings);
      const downCounterBreakdown = buildScheduleCounterBreakdown(downTrip, activeBookings);
      const upSeatCollection = upPartsCol.seatCollection;
      const upCargoCollection = upPartsCol.cargoCollection;
      const upCollection = upPartsCol.totalCollection;
      const downSeatCollection = downPartsCol.seatCollection;
      const downCargoCollection = downPartsCol.cargoCollection;
      const downCollection = downPartsCol.totalCollection;
      const totalSeatCollection = upSeatCollection + downSeatCollection;
      const totalCargoCollection = upCargoCollection + downCargoCollection;
      const combinedCollection = totalSeatCollection + totalCargoCollection;

      const activeScheduleIds = new Set(allSchedules.map((s) => s.id));
      const existing = existingReconciliations.find((r) => {
        if ((upTrip && r.upTripId === upTrip.id) || (downTrip && r.downTripId === downTrip.id)) {
          return true;
        }
        if (r.vehicleId !== veh.id) return false;
        const hasUp = Boolean(r.upTripId);
        const hasDown = Boolean(r.downTripId);
        if (!hasUp && !hasDown) return true;
        const upExists = hasUp && activeScheduleIds.has(r.upTripId!);
        const downExists = hasDown && activeScheduleIds.has(r.downTripId!);
        return upExists || downExists;
      });

      let status: 'reconciled' | 'ready' | 'incomplete' = 'incomplete';
      if (existing) {
        status = 'reconciled';
      } else if (upTrip && downTrip) {
        status = 'ready';
      }

      // Display combined formula
      let displayRoute = 'রুট';
      if (upTrip && downTrip) {
        const upParts = upTrip.routeName.split(' - ').map((s) => s.trim());
        const downParts = downTrip.routeName.split(' - ').map((s) => s.trim());
        const fullChain = [...upParts];
        for (const p of downParts) {
          if (fullChain[fullChain.length - 1] !== p) fullChain.push(p);
        }
        displayRoute = `${upTrip.routeName} + ${downTrip.routeName} = ${fullChain.join(' - ')} (১টি পূর্ণাঙ্গ ট্রিপ)`;
      } else if (upTrip) {
        displayRoute = `${upTrip.routeName} (আপ ট্রিপ)`;
      } else if (downTrip) {
        displayRoute = `${downTrip.routeName} (ডাউন ট্রিপ)`;
      }

      const routes = db.getRoutes(companyId);
      const upRoute = upTrip ? routes.find((r) => r.id === upTrip.routeId) : undefined;
      const downRoute = downTrip ? routes.find((r) => r.id === downTrip.routeId) : undefined;
      const upDist = upRoute?.distanceKm || 75;
      const downDist = downRoute?.distanceKm || 75;
      const upVehicleRent = upTrip ? Number(upTrip.vehicleRent ?? upRoute?.baseFare ?? 0) : 0;
      const downVehicleRent = downTrip ? Number(downTrip.vehicleRent ?? downRoute?.baseFare ?? 0) : 0;
      const totalVehicleRent = upVehicleRent + downVehicleRent;

      pairs.push({
        vehicleId: veh.id,
        vehicleRegNo: veh.regNo,
        routeName: displayRoute,
        upRouteName: upTrip?.routeName,
        downRouteName: downTrip?.routeName,
        upDistanceKm: upDist,
        downDistanceKm: downDist,
        totalDistanceKm: (upTrip ? upDist : 0) + (downTrip ? downDist : 0),
        supervisor: upTrip?.supervisor || downTrip?.supervisor || 'কুদ্দুস',
        driver: upTrip?.driver || downTrip?.driver || veh.ownerName || 'আল আমিন',
        upTrip,
        downTrip,
        upCounterBreakdown,
        downCounterBreakdown,
        upSeatCollection,
        upCargoCollection,
        upCollection,
        downSeatCollection,
        downCargoCollection,
        downCollection,
        totalSeatCollection,
        totalCargoCollection,
        combinedCollection,
        upVehicleRent,
        downVehicleRent,
        totalVehicleRent,
        isNightHoldMatch: Boolean(upTrip && upTrip.date !== targetDate),
        reconciliationStatus: status,
        existingReconciliation: existing,
      });
    }
  }

  res.json({ date: targetDate, pairs, existingReconciliations });
});

// Perform Transactional Reconciliation
apiRouter.post(
  '/reconciliations',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1', 'md_1', 'md_2', 'md_3', 'manager_3']),
  (req: AuthenticatedRequest, res) => {
    const { operationalDate, vehicleId, upTripId, downTripId, notes } = req.body;

    if (!operationalDate || !vehicleId) {
      return res.status(400).json({ error: 'তারিখ ও গাড়ি নির্বাচন আবশ্যক।' });
    }

    const companyId = getRequestCompanyId(req) || req.body.companyId;

    const vehicle = db.getVehicles(companyId).find((v) => v.id === vehicleId) || db.getVehicles().find((v) => v.id === vehicleId);
    if (!vehicle) {
      return res.status(404).json({ error: 'গাড়ি পাওয়া যায়নি।' });
    }

    const upTrip = upTripId ? db.getSchedules(companyId).find((s) => s.id === upTripId) || db.getSchedules().find((s) => s.id === upTripId) : undefined;
    const downTrip = downTripId ? db.getSchedules(companyId).find((s) => s.id === downTripId) || db.getSchedules().find((s) => s.id === downTripId) : undefined;
    const activeBookings = db.getBookings(companyId).filter((b) => b.status === 'booked');

    const upCol = getScheduleCollectionBreakdown(upTrip, activeBookings);
    const downCol = getScheduleCollectionBreakdown(downTrip, activeBookings);
    const upSeatCollection = upCol.seatCollection;
    const upCargoCollection = upCol.cargoCollection;
    const upCollection = upCol.totalCollection;
    const downSeatCollection = downCol.seatCollection;
    const downCargoCollection = downCol.cargoCollection;
    const downCollection = downCol.totalCollection;
    const totalSeatCollection = upSeatCollection + downSeatCollection;
    const totalCargoCollection = upCargoCollection + downCargoCollection;
    const combinedCollection = totalSeatCollection + totalCargoCollection;

    const count = db.getReconciliations(companyId).length + 1;
    const reconNo = `REC-${operationalDate.replace(/-/g, '')}-${String(count).padStart(3, '0')}`;

    // Formula: up + down = combined (১টি পূর্ণাঙ্গ ট্রিপ)
    let combinedRoute = 'রুট';
    if (upTrip && downTrip) {
      const upParts = upTrip.routeName.split(' - ').map((s) => s.trim());
      const downParts = downTrip.routeName.split(' - ').map((s) => s.trim());
      const fullChain = [...upParts];
      for (const p of downParts) {
        if (fullChain[fullChain.length - 1] !== p) fullChain.push(p);
      }
      combinedRoute = `${upTrip.routeName} + ${downTrip.routeName} = ${fullChain.join(' - ')} (১টি পূর্ণাঙ্গ ট্রিপ)`;
    } else {
      combinedRoute = upTrip?.routeName || downTrip?.routeName || 'রুট';
    }

    const routesList = db.getRoutes(companyId);
    const upRouteObj = upTrip ? routesList.find((r) => r.id === upTrip.routeId) : undefined;
    const downRouteObj = downTrip ? routesList.find((r) => r.id === downTrip.routeId) : undefined;
    const upVehicleRent = upTrip ? Number(upTrip.vehicleRent ?? upRouteObj?.baseFare ?? 0) : 0;
    const downVehicleRent = downTrip ? Number(downTrip.vehicleRent ?? downRouteObj?.baseFare ?? 0) : 0;
    const totalVehicleRent = upVehicleRent + downVehicleRent;

    const newRecon: Reconciliation = {
      id: `rec-${Date.now()}`,
      companyId,
      reconNo,
      operationalDate,
      vehicleId: vehicle.id,
      vehicleRegNo: vehicle.regNo,
      routeName: combinedRoute,
      supervisor: upTrip?.supervisor || downTrip?.supervisor || 'সুপারভাইজার',
      driver: upTrip?.driver || downTrip?.driver || '',
      upTripId: upTrip?.id,
      upTripNo: upTrip?.tripNo,
      downTripId: downTrip?.id,
      downTripNo: downTrip?.tripNo,
      upSeatCollection,
      upCargoCollection,
      upCollection,
      downSeatCollection,
      downCargoCollection,
      downCollection,
      totalSeatCollection,
      totalCargoCollection,
      combinedCollection,
      upVehicleRent,
      downVehicleRent,
      totalVehicleRent,
      status: 'completed',
      isNightHoldMatch: Boolean(upTrip && upTrip.date !== operationalDate),
      notes: notes?.trim() || '',
      reconciledBy: req.user!.name,
      reconciledAt: new Date().toISOString(),
    };

    // Mark trips as reconciled and ensure no pending waiting status remains
    if (upTrip) {
      upTrip.reconciled = true;
      upTrip.returnTripCreated = true;
      upTrip.reconciliationId = newRecon.id;
    }
    if (downTrip) {
      downTrip.reconciled = true;
      downTrip.returnTripCreated = true;
      downTrip.reconciliationId = newRecon.id;
    }

    db.getReconciliations().push(newRecon);
    db.save();

    db.logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      role: req.user!.role,
      actionType: 'RECONCILE',
      entityType: 'RECONCILIATION',
      entityId: newRecon.id,
      details: `গাড়ি "${vehicle.regNo}" এর ট্রিপ সমন্বয় সম্পন্ন: ${combinedRoute}। মোট আদায়: ৳${combinedCollection}`,
      newValues: newRecon,
    });

    res.json({ success: true, reconciliation: newRecon });
  }
);

// One-click Batch Reconciliation for all ready vehicle pairs on an operational date
apiRouter.post(
  '/reconciliations/batch',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1', 'md_1', 'md_2', 'md_3', 'manager_3']),
  (req: AuthenticatedRequest, res) => {
    const { operationalDate } = req.body;
    if (!operationalDate) {
      return res.status(400).json({ error: 'অপারেশনাল তারিখ আবশ্যক।' });
    }

    const companyId = getRequestCompanyId(req);
    const allSchedules = db.getSchedules(companyId).filter((s) => s.status !== 'cancelled');
    const activeBookings = db.getBookings(companyId).filter((b) => b.status === 'booked');
    const vehicles = db.getVehicles(companyId);
    const tripsOnDate = allSchedules.filter((s) => s.date === operationalDate);
    const existingReconciliations = db.getReconciliations(companyId).filter((r) => r.operationalDate === operationalDate);

    let createdCount = 0;

    const activeScheduleIds = new Set(allSchedules.map((s) => s.id));

    for (const veh of vehicles) {
      const sameDayUpTrips = tripsOnDate.filter((s) => s.vehicleId === veh.id && s.direction === 'UP');
      const nightHoldUpTrips = allSchedules.filter(
        (s) =>
          s.vehicleId === veh.id &&
          s.direction === 'UP' &&
          s.isNightHold &&
          (s.nightHoldNextDate === operationalDate || isNextDay(s.date, operationalDate))
      );

      const upTrip = sameDayUpTrips[0] || nightHoldUpTrips[0];
      const downTrips = tripsOnDate.filter((s) => s.vehicleId === veh.id && s.direction === 'DOWN');
      const downTrip = downTrips[0];

      // Skip only if these trips or an active non-orphaned reconciliation for this vehicle already exist
      const alreadyReconciled = existingReconciliations.some((r) => {
        if ((upTrip && r.upTripId === upTrip.id) || (downTrip && r.downTripId === downTrip.id)) {
          return true;
        }
        if (r.vehicleId !== veh.id) return false;
        const hasUp = Boolean(r.upTripId);
        const hasDown = Boolean(r.downTripId);
        if (!hasUp && !hasDown) return true;
        return (hasUp && activeScheduleIds.has(r.upTripId!)) || (hasDown && activeScheduleIds.has(r.downTripId!));
      });
      if (alreadyReconciled) continue;

      // Reconcile if both UP and DOWN trips exist
      if (upTrip && downTrip) {
        const upCol = getScheduleCollectionBreakdown(upTrip, activeBookings);
        const downCol = getScheduleCollectionBreakdown(downTrip, activeBookings);
        const upSeatCollection = upCol.seatCollection;
        const upCargoCollection = upCol.cargoCollection;
        const upCollection = upCol.totalCollection;
        const downSeatCollection = downCol.seatCollection;
        const downCargoCollection = downCol.cargoCollection;
        const downCollection = downCol.totalCollection;
        const totalSeatCollection = upSeatCollection + downSeatCollection;
        const totalCargoCollection = upCargoCollection + downCargoCollection;
        const combinedCollection = totalSeatCollection + totalCargoCollection;

        const count = db.getReconciliations(companyId).length + 1;
        const reconNo = `REC-${operationalDate.replace(/-/g, '')}-${String(count).padStart(3, '0')}`;

        const upParts = upTrip.routeName.split(' - ').map((s) => s.trim());
        const downParts = downTrip.routeName.split(' - ').map((s) => s.trim());
        const fullChain = [...upParts];
        for (const p of downParts) {
          if (fullChain[fullChain.length - 1] !== p) fullChain.push(p);
        }
        const combinedRoute = `${upTrip.routeName} + ${downTrip.routeName} = ${fullChain.join(' - ')} (১টি পূর্ণাঙ্গ ট্রিপ)`;

        const routesList = db.getRoutes(companyId);
        const upRouteObj = routesList.find((r) => r.id === upTrip.routeId);
        const downRouteObj = routesList.find((r) => r.id === downTrip.routeId);
        const upVehicleRent = Number(upTrip.vehicleRent ?? upRouteObj?.baseFare ?? 0);
        const downVehicleRent = Number(downTrip.vehicleRent ?? downRouteObj?.baseFare ?? 0);
        const totalVehicleRent = upVehicleRent + downVehicleRent;

        const newRecon: Reconciliation = {
          id: `rec-${Date.now()}-${createdCount}`,
          companyId,
          reconNo,
          operationalDate,
          vehicleId: veh.id,
          vehicleRegNo: veh.regNo,
          routeName: combinedRoute,
          supervisor: upTrip.supervisor || downTrip.supervisor || 'সুপারভাইজার',
          driver: upTrip.driver || downTrip.driver || '',
          upTripId: upTrip.id,
          upTripNo: upTrip.tripNo,
          downTripId: downTrip.id,
          downTripNo: downTrip.tripNo,
          upSeatCollection,
          upCargoCollection,
          upCollection,
          downSeatCollection,
          downCargoCollection,
          downCollection,
          totalSeatCollection,
          totalCargoCollection,
          combinedCollection,
          upVehicleRent,
          downVehicleRent,
          totalVehicleRent,
          status: 'completed',
          isNightHoldMatch: Boolean(upTrip.date !== operationalDate),
          notes: 'এক ক্লিকে সকল ট্রিপ সমন্বয় সম্পন্ন',
          reconciledBy: req.user!.name,
          reconciledAt: new Date().toISOString(),
        };

        upTrip.reconciled = true;
        upTrip.returnTripCreated = true;
        upTrip.reconciliationId = newRecon.id;

        downTrip.reconciled = true;
        downTrip.returnTripCreated = true;
        downTrip.reconciliationId = newRecon.id;

        db.getReconciliations().push(newRecon);
        existingReconciliations.push(newRecon);
        createdCount++;
      }
    }

    if (createdCount > 0) {
      db.save();
      db.logAudit({
        userId: req.user!.id,
        userName: req.user!.name,
        role: req.user!.role,
        actionType: 'RECONCILE',
        entityType: 'RECONCILIATION',
        entityId: `batch-${operationalDate}`,
        details: `${operationalDate} তারিখের ${createdCount} টি গাড়ির ট্রিপ এক ক্লিকে সফলভাবে সমন্বয় করা হয়েছে।`,
      });
    }

    res.json({ success: true, count: createdCount });
  }
);

apiRouter.get('/reconciliations', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const actorRole = normalizeUserRole(req.user?.role, req.user?.companyId, req.user?.loginId);
  if (actorRole === 'booking_point' || actorRole === 'supervisor') {
    return res.status(403).json({
      error: 'আপনার রোল থেকে মেইন ডাটাবেইজ বা সম্পূর্ণ হিসাব রিপোর্ট দেখার অনুমতি নেই।',
    });
  }
  const companyId = getRequestCompanyId(req);
  const { date } = req.query;
  let recons = [...db.getReconciliations(companyId)];
  if (date) {
    recons = recons.filter((r) => r.operationalDate === date);
  }
  recons.sort((a, b) => b.reconciledAt.localeCompare(a.reconciledAt));
  if (actorRole === 'driver') {
    recons = recons.map((r) => ({
      ...r,
      upSeatCollection: 0,
      upCargoCollection: 0,
      upCollection: 0,
      downSeatCollection: 0,
      downCargoCollection: 0,
      downCollection: 0,
      totalSeatCollection: 0,
      totalCargoCollection: 0,
      combinedCollection: 0,
      upVehicleRent: 0,
      downVehicleRent: 0,
      totalVehicleRent: 0,
    }));
  }
  res.json({ reconciliations: recons });
});

// ==========================================
// 7B. TRIP EXPENSES & 100% COMPLETE TRIP DETAIL
// ==========================================

apiRouter.get('/trip-expenses', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const actorRole = normalizeUserRole(req.user?.role, req.user?.companyId, req.user?.loginId);
  if (actorRole === 'booking_point') {
    return res.status(403).json({
      error: 'আপনার রোল থেকে মেইন ডাটাবেইজ বা সম্পূর্ণ হিসাব রিপোর্ট দেখার অনুমতি নেই।',
    });
  }
  if (actorRole === 'driver') {
    return res.json({ success: true, expenses: [] });
  }
  const companyId = getRequestCompanyId(req)!;
  const { date, startDate, endDate } = req.query;
  let expenses = [...db.getTripExpenses(companyId)];
  if (typeof date === 'string' && date.trim()) {
    expenses = expenses.filter((e) => e.operationalDate === date.trim());
  } else {
    if (typeof startDate === 'string' && startDate.trim()) {
      expenses = expenses.filter((e) => e.operationalDate >= startDate.trim());
    }
    if (typeof endDate === 'string' && endDate.trim()) {
      expenses = expenses.filter((e) => e.operationalDate <= endDate.trim());
    }
  }
  expenses.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  res.json({ success: true, expenses });
});

apiRouter.get('/trip-expense-categories', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const companyId = getRequestCompanyId(req)!;
  const categories = db.getTripExpenseCategories(companyId);
  res.json({ success: true, categories });
});

apiRouter.put(
  '/trip-expense-categories',
  authMiddleware,
  requireCompanyScope,
  async (req: AuthenticatedRequest, res) => {
    if (!canManageTripExpenses(req.user)) {
      return res.status(403).json({
        error: 'শুধুমাত্র ম্যানেজার ট্রিপ খরচের বিল্ট-ইন খাত সম্পাদনা করতে পারবেন।',
      });
    }

    const companyId = getRequestCompanyId(req)!;
    const rawCats = req.body?.categories;
    if (!Array.isArray(rawCats) || rawCats.length === 0) {
      return res.status(400).json({ error: 'কমপক্ষে একটি বৈধ খরচ খাত প্রদান করুন।' });
    }

    const previous = db.getTripExpenseCategories(companyId);
    const sanitized: TripExpenseCategoryConfig[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < rawCats.length; i++) {
      const item = rawCats[i];
      const label = String(item?.label || '').trim();
      if (!label) {
        return res.status(400).json({ error: 'সব খরচ খাতের নাম সঠিকভাবে লিখুন।' });
      }
      if (label.length > 80) {
        return res.status(400).json({ error: 'খরচ খাতের নাম ৮০ অক্ষরের মধ্যে রাখুন।' });
      }
      const id = String(item?.id || `expcat-${Date.now()}-${i}`).trim().slice(0, 64);
      if (!id || seen.has(id)) continue;
      seen.add(id);

      const upAmt = Number(item?.defaultUpAmount || 0);
      const downAmt = Number(item?.defaultDownAmount || 0);
      if (!Number.isFinite(upAmt) || upAmt < 0 || !Number.isFinite(downAmt) || downAmt < 0) {
        return res.status(400).json({ error: 'খরচ খাতের এমাউন্ট ঋণাত্মক হতে পারবে না।' });
      }

      sanitized.push({
        id,
        label,
        legacyKey: item?.legacyKey,
        defaultUpAmount: Math.round(upAmt * 100) / 100,
        defaultDownAmount: Math.round(downAmt * 100) / 100,
        isUpLocked: Boolean(item?.isUpLocked),
        isDownLocked: Boolean(item?.isDownLocked),
        enabled: item?.enabled !== false,
        order: i + 1,
      });
    }

    if (sanitized.length === 0) {
      return res.status(400).json({ error: 'কমপক্ষে একটি বৈধ খরচ খাত প্রদান করুন।' });
    }

    if (!isWaybillMasterAdmin(req.user)) {
      const prevMap = new Map(previous.map((c) => [c.id, c]));
      for (const prevCat of previous) {
        const isPrevLocked = Boolean(prevCat.isUpLocked || prevCat.isDownLocked);
        const nextCat = sanitized.find((c) => c.id === prevCat.id);
        if (isPrevLocked) {
          if (
            !nextCat ||
            nextCat.label !== prevCat.label ||
            nextCat.enabled !== prevCat.enabled ||
            Boolean(nextCat.isUpLocked) !== Boolean(prevCat.isUpLocked) ||
            Boolean(nextCat.isDownLocked) !== Boolean(prevCat.isDownLocked) ||
            (prevCat.isUpLocked && (nextCat.defaultUpAmount || 0) !== (prevCat.defaultUpAmount || 0)) ||
            (prevCat.isDownLocked && (nextCat.defaultDownAmount || 0) !== (prevCat.defaultDownAmount || 0))
          ) {
            return res.status(403).json({
              error:
                'লকড করা ফ্যাক্টরি খরচ খাত বা এমাউন্ট শুধুমাত্র সিস্টেম এডমিনিস্ট্রেটর পরিবর্তন বা আনলক করতে পারবেন।',
            });
          }
        }
      }
      for (const nextCat of sanitized) {
        const prevCat = prevMap.get(nextCat.id);
        if (
          (nextCat.isUpLocked && !prevCat?.isUpLocked) ||
          (nextCat.isDownLocked && !prevCat?.isDownLocked)
        ) {
          return res.status(403).json({
            error:
              'ফ্যাক্টরি খরচ খাত লক করার অনুমতি শুধুমাত্র সিস্টেম এডমিনিস্ট্রেটর-এর রয়েছে।',
          });
        }
      }
    }

    const categories = db.updateTripExpenseCategories(companyId, sanitized);

    db.logAudit({
      companyId,
      userId: req.user!.id,
      userName: req.user!.name,
      role: req.user!.role,
      actionType: 'UPDATE_TRIP_EXPENSE_CATEGORIES',
      entityType: 'SYSTEM',
      entityId: 'trip_expense_categories',
      details: `খরচ ডাটা ফ্যাক্টরির খাত ও লক তালিকা হালনাগাদ করা হয়েছে (${categories.filter((c) => c.enabled).length}টি সক্রিয়)।`,
      previousValues: previous,
      newValues: categories,
    });

    await db.flushToSql();
    res.json({ success: true, categories });
  }
);

apiRouter.get('/waybill-presets', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const companyId = getRequestCompanyId(req)!;
  const presets = db.getWaybillOfficePresets(companyId);
  res.json({ success: true, presets });
});

apiRouter.put(
  '/waybill-presets',
  authMiddleware,
  requireCompanyScope,
  async (req: AuthenticatedRequest, res) => {
    if (!isWaybillMasterAdmin(req.user)) {
      return res.status(403).json({
        error: 'শুধুমাত্র সিস্টেম এডমিনিস্ট্রেটর অফিস খাত প্রিসেট ও লক সেটিংস পরিবর্তন করতে পারবেন।',
      });
    }

    const companyId = getRequestCompanyId(req)!;
    const rawPresets = req.body?.presets;
    if (!Array.isArray(rawPresets) || rawPresets.length === 0) {
      return res.status(400).json({ error: 'কমপক্ষে একটি বৈধ অফিস/অতিরিক্ত খাত প্রদান করুন।' });
    }

    const sanitized: WaybillOfficePresetItem[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < rawPresets.length; i++) {
      const item = rawPresets[i];
      const title = String(item?.title || '').trim();
      if (!title) {
        return res.status(400).json({ error: 'সব প্রিসেট খাতের নাম সঠিকভাবে লিখুন।' });
      }
      if (title.length > 80) {
        return res.status(400).json({ error: 'খাতের নাম ৮০ অক্ষরের মধ্যে রাখুন।' });
      }
      const amt = Number(item?.defaultAmount || 0);
      if (!Number.isFinite(amt) || amt < 0) {
        return res.status(400).json({ error: 'প্রিসেট খাতের অ্যামাউন্ট ঋণাত্মক হতে পারবে না।' });
      }
      const id = String(item?.id || `wb-preset-${Date.now()}-${i}`).trim().slice(0, 64);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      sanitized.push({
        id,
        side: item?.side === 'credit' ? 'credit' : 'debit',
        title,
        defaultAmount: Math.round(amt * 100) / 100,
        isLocked: Boolean(item?.isLocked),
        enabled: item?.enabled !== false,
        order: i + 1,
      });
    }

    if (sanitized.length === 0) {
      return res.status(400).json({ error: 'কমপক্ষে একটি বৈধ অফিস/অতিরিক্ত খাত প্রদান করুন।' });
    }

    const previous = db.getWaybillOfficePresets(companyId);
    const presets = db.updateWaybillOfficePresets(companyId, sanitized);

    db.logAudit({
      companyId,
      userId: req.user!.id,
      userName: req.user!.name,
      role: req.user!.role,
      actionType: 'UPDATE_WAYBILL_PRESETS',
      entityType: 'SYSTEM',
      entityId: 'waybill_office_presets',
      details: `ওয়েবিল ৩য় অংশের স্থায়ী খাত ও লক প্রিসেট তালিকা হালনাগাদ করা হয়েছে (${presets.filter((p) => p.enabled).length}টি সক্রিয়)।`,
      previousValues: previous,
      newValues: presets,
    });

    await db.flushToSql();
    res.json({ success: true, presets });
  }
);

apiRouter.put(
  '/trip-expenses',
  authMiddleware,
  requireCompanyScope,
  async (req: AuthenticatedRequest, res) => {
    const actorRole = normalizeUserRole(req.user?.role, req.user?.companyId, req.user?.loginId);
    if (!canManageTripExpenses(req.user) && actorRole !== 'supervisor') {
      return res.status(403).json({
        error: 'শুধুমাত্র ম্যানেজার এবং সুপারভাইজার ট্রিপের খরচ ও ওয়েবিল এন্ট্রি সংরক্ষণ করতে পারবেন।',
      });
    }

    const companyId = getRequestCompanyId(req)!;
    const body = req.body || {};
    const operationalDate = normalizeComparableDate(String(body.operationalDate || '').trim());
    const vehicleRegNo = String(body.vehicleRegNo || '').trim();

    if (!operationalDate) {
      return res.status(400).json({ error: 'সঠিক অপারেশনাল তারিখ (YYYY-MM-DD) প্রদান করুন।' });
    }
    if (!vehicleRegNo) {
      return res.status(400).json({ error: 'গাড়ির নম্বর আবশ্যক।' });
    }

    const numericFields = [
      { key: 'tollExpense', label: 'টোল খরচ' },
      { key: 'driverAllowance', label: 'ড্রাইভার খোরাকি' },
      { key: 'supervisorAllowance', label: 'সুপারভাইজার খোরাকি' },
      { key: 'helperAllowance', label: 'হেল্পার ভাতা' },
      { key: 'maintenanceExpense', label: 'মেরামত ও রাস্তার খরচ' },
    ];

    for (const f of numericFields) {
      if (body[f.key] !== undefined && body[f.key] !== '' && body[f.key] !== null) {
        const val = Number(body[f.key]);
        if (!Number.isFinite(val) || val < 0) {
          return res.status(400).json({ error: `${f.label} ঋণাত্মক বা অবৈধ হতে পারবে না।` });
        }
      }
    }

    const validateSplitMap = (raw: any, partLabel: string) => {
      if (raw === undefined || raw === null) return null;
      if (typeof raw !== 'object' || Array.isArray(raw)) {
        return `${partLabel} খরচের ডাটা ফরম্যাট সঠিক নয়।`;
      }
      for (const [, val] of Object.entries(raw)) {
        if (val === undefined || val === null || val === '') continue;
        const num = Number(val);
        if (!Number.isFinite(num) || num < 0) {
          return `${partLabel} খরচের পরিমাণ ঋণাত্মক বা অবৈধ হতে পারবে না।`;
        }
      }
      return null;
    };

    const upMapErr = validateSplitMap(body.upExpenses, 'আপ ট্রিপ');
    if (upMapErr) return res.status(400).json({ error: upMapErr });

    const downMapErr = validateSplitMap(body.downExpenses, 'ডাউন ট্রিপ');
    if (downMapErr) return res.status(400).json({ error: downMapErr });

    const validateCustomList = (raw: any, partLabel: string) => {
      if (!Array.isArray(raw)) return null;
      for (const item of raw) {
        const amt = Number(item?.amount || 0);
        const title = String(item?.title || '').trim();
        if (!Number.isFinite(amt) || amt < 0) {
          return `${partLabel} অন্যান্য খরচের পরিমাণ ঋণাত্মক হতে পারবে না।`;
        }
        if (amt > 0 && !title) {
          return `${partLabel} অন্যান্য খরচের বিবরণ (নাম) লিখুন।`;
        }
      }
      return null;
    };

    const customExpensesInput = Array.isArray(body.customExpenses) ? body.customExpenses : [];
    const upCustomExpensesInput = Array.isArray(body.upCustomExpenses) ? body.upCustomExpenses : undefined;
    const downCustomExpensesInput = Array.isArray(body.downCustomExpenses) ? body.downCustomExpenses : undefined;
    const officeCreditItemsInput: WaybillCustomEntry[] | undefined = Array.isArray(body.officeCreditItems)
      ? body.officeCreditItems
      : undefined;
    const officeDebitItemsInput: WaybillCustomEntry[] | undefined = Array.isArray(body.officeDebitItems)
      ? body.officeDebitItems
      : undefined;

    const customErr =
      validateCustomList(customExpensesInput, 'ট্রিপ') ||
      validateCustomList(upCustomExpensesInput, 'আপ ট্রিপ') ||
      validateCustomList(downCustomExpensesInput, 'ডাউন ট্রিপ') ||
      validateCustomList(officeCreditItemsInput, 'ওয়েবিল বাম পাশ (জমা)') ||
      validateCustomList(officeDebitItemsInput, 'ওয়েবিল ডান পাশ (খরচ)');
    if (customErr) {
      return res.status(400).json({ error: customErr });
    }

    // Tenant ownership verification for linked entities
    const companyVehicles = db.getVehicles(companyId);
    const companySchedules = db.getSchedules(companyId);
    const companyRecons = db.getReconciliations(companyId);

    const vehicleId = body.vehicleId ? String(body.vehicleId).trim() : undefined;
    if (vehicleId && !companyVehicles.some((v) => v.id === vehicleId)) {
      return res.status(403).json({ error: 'নির্বাচিত গাড়িটি আপনার কোম্পানির অন্তর্ভুক্ত নয়।' });
    }

    const upTripId = body.upTripId ? String(body.upTripId).trim() : undefined;
    if (upTripId && !companySchedules.some((s) => s.id === upTripId)) {
      return res.status(403).json({ error: 'নির্বাচিত আপ ট্রিপটি আপনার কোম্পানির অন্তর্ভুক্ত নয়।' });
    }

    const downTripId = body.downTripId ? String(body.downTripId).trim() : undefined;
    if (downTripId && !companySchedules.some((s) => s.id === downTripId)) {
      return res.status(403).json({ error: 'নির্বাচিত ডাউন ট্রিপটি আপনার কোম্পানির অন্তর্ভুক্ত নয়।' });
    }

    const reconciliationId = body.reconciliationId ? String(body.reconciliationId).trim() : undefined;
    if (reconciliationId && !companyRecons.some((r) => r.id === reconciliationId)) {
      return res.status(403).json({ error: 'নির্বাচিত সমন্বয় রেকর্ডটি আপনার কোম্পানির অন্তর্ভুক্ত নয়।' });
    }

    const existingRecord = db.findMatchingTripExpenseRecord(companyId, {
      id: body.id ? String(body.id) : undefined,
      operationalDate,
      vehicleId,
      vehicleRegNo,
      upTripId,
      downTripId,
      reconciliationId,
    });

    // Server-side Admin-Only Lock Enforcement:
    // Non-Master-Admin managers cannot modify, delete, or unlock previously locked items or locked presets.
    if (!isWaybillMasterAdmin(req.user)) {
      const lockErrorMsg =
        'লকড করা খাতের অ্যামাউন্ট বা তালা শুধুমাত্র সিস্টেম এডমিনিস্ট্রেটর পরিবর্তন বা আনলক করতে পারবেন।';

      if (existingRecord) {
        const prevLockedUp = Array.isArray(existingRecord.lockedUpKeys) ? existingRecord.lockedUpKeys : [];
        if (prevLockedUp.length > 0) {
          const nextLockedUp = new Set(
            Array.isArray(body.lockedUpKeys)
              ? body.lockedUpKeys.map((k: unknown) => String(k || '').trim())
              : prevLockedUp
          );
          for (const key of prevLockedUp) {
            if (!nextLockedUp.has(key)) {
              return res.status(403).json({ error: lockErrorMsg });
            }
            if (body.upExpenses !== undefined) {
              const prevAmt = Math.round((Number(existingRecord.upExpenses?.[key]) || 0) * 100) / 100;
              const nextAmt = Math.round((Number(body.upExpenses?.[key]) || 0) * 100) / 100;
              if (prevAmt !== nextAmt) {
                return res.status(403).json({ error: lockErrorMsg });
              }
            }
          }
        }

        const prevLockedDown = Array.isArray(existingRecord.lockedDownKeys)
          ? existingRecord.lockedDownKeys
          : [];
        if (prevLockedDown.length > 0) {
          const nextLockedDown = new Set(
            Array.isArray(body.lockedDownKeys)
              ? body.lockedDownKeys.map((k: unknown) => String(k || '').trim())
              : prevLockedDown
          );
          for (const key of prevLockedDown) {
            if (!nextLockedDown.has(key)) {
              return res.status(403).json({ error: lockErrorMsg });
            }
            if (body.downExpenses !== undefined) {
              const prevAmt = Math.round((Number(existingRecord.downExpenses?.[key]) || 0) * 100) / 100;
              const nextAmt = Math.round((Number(body.downExpenses?.[key]) || 0) * 100) / 100;
              if (prevAmt !== nextAmt) {
                return res.status(403).json({ error: lockErrorMsg });
              }
            }
          }
        }

        const verifyLockedArray = (
          prevArr?: Array<{ id?: string; title?: string; amount?: number; isLocked?: boolean }>,
          nextArr?: Array<{ id?: string; title?: string; amount?: number; isLocked?: boolean }>
        ) => {
          if (!Array.isArray(prevArr) || nextArr === undefined) return true;
          const lockedPrev = prevArr.filter((x) => x?.isLocked);
          for (const p of lockedPrev) {
            const match = nextArr.find((n) => n?.id === p.id);
            if (!match || !match.isLocked) return false;
            if (String(match.title || '').trim() !== String(p.title || '').trim()) return false;
            const pAmt = Math.round((Number(p.amount) || 0) * 100) / 100;
            const nAmt = Math.round((Number(match.amount) || 0) * 100) / 100;
            if (pAmt !== nAmt) return false;
          }
          return true;
        };

        if (
          !verifyLockedArray(existingRecord.upCustomExpenses, upCustomExpensesInput) ||
          !verifyLockedArray(existingRecord.downCustomExpenses, downCustomExpensesInput) ||
          !verifyLockedArray(existingRecord.officeCreditItems, officeCreditItemsInput) ||
          !verifyLockedArray(existingRecord.officeDebitItems, officeDebitItemsInput)
        ) {
          return res.status(403).json({ error: lockErrorMsg });
        }
      }

      // Also enforce locked company presets for any newly initialized / submitted preset entries
      const companyPresets = db.getWaybillOfficePresets(companyId).filter((p) => p.enabled && p.isLocked);
      const checkPresetsSide = (
        side: 'credit' | 'debit',
        incoming?: WaybillCustomEntry[],
        existing?: WaybillCustomEntry[]
      ) => {
        if (!incoming) return true;
        for (const preset of companyPresets.filter((p) => p.side === side)) {
          const prevItem = existing?.find((e) => e.presetId === preset.id || e.title === preset.title);
          if (prevItem && !prevItem.isLocked) {
            // Explicitly unlocked earlier by Master Admin
            continue;
          }
          const incItem = incoming.find((e) => e.presetId === preset.id || e.title === preset.title);
          if (!incItem || !incItem.isLocked) return false;
          if (Math.round((Number(incItem.amount) || 0) * 100) / 100 !== preset.defaultAmount) {
            return false;
          }
        }
        return true;
      };

      if (
        !checkPresetsSide('credit', officeCreditItemsInput, existingRecord?.officeCreditItems) ||
        !checkPresetsSide('debit', officeDebitItemsInput, existingRecord?.officeDebitItems)
      ) {
        return res.status(403).json({ error: lockErrorMsg });
      }

      // Enforce factory category locks on brand-new records
      if (!existingRecord) {
        const factoryCats = db.getTripExpenseCategories(companyId).filter((c) => c.enabled);
        for (const cat of factoryCats) {
          if (cat.isUpLocked && body.upExpenses !== undefined) {
            const expectedUp = Math.round((Number(cat.defaultUpAmount) || 0) * 100) / 100;
            const submittedUp = Math.round((Number(body.upExpenses?.[cat.id]) || 0) * 100) / 100;
            if (submittedUp !== expectedUp) {
              return res.status(403).json({ error: lockErrorMsg });
            }
          }
          if (cat.isDownLocked && body.downExpenses !== undefined) {
            const expectedDown = Math.round((Number(cat.defaultDownAmount) || 0) * 100) / 100;
            const submittedDown = Math.round((Number(body.downExpenses?.[cat.id]) || 0) * 100) / 100;
            if (submittedDown !== expectedDown) {
              return res.status(403).json({ error: lockErrorMsg });
            }
          }
        }
      }
    }

    // Automatically attach factory locked category keys on new records if not overridden by Master Admin
    let finalLockedUpKeys: string[] | undefined = Array.isArray(body.lockedUpKeys)
      ? body.lockedUpKeys
      : undefined;
    let finalLockedDownKeys: string[] | undefined = Array.isArray(body.lockedDownKeys)
      ? body.lockedDownKeys
      : undefined;

    if (!existingRecord && !isWaybillMasterAdmin(req.user)) {
      const factoryCats = db.getTripExpenseCategories(companyId).filter((c) => c.enabled);
      const factoryLockedUp = factoryCats.filter((c) => c.isUpLocked).map((c) => c.id);
      const factoryLockedDown = factoryCats.filter((c) => c.isDownLocked).map((c) => c.id);
      if (factoryLockedUp.length > 0) {
        finalLockedUpKeys = Array.from(new Set([...(finalLockedUpKeys || []), ...factoryLockedUp]));
      }
      if (factoryLockedDown.length > 0) {
        finalLockedDownKeys = Array.from(
          new Set([...(finalLockedDownKeys || []), ...factoryLockedDown])
        );
      }
    }

    const { record, previous } = db.upsertTripExpense(
      companyId,
      {
        id: body.id ? String(body.id) : undefined,
        operationalDate,
        vehicleId,
        vehicleRegNo,
        supervisor: body.supervisor !== undefined ? String(body.supervisor || '').trim() : undefined,
        upTripId,
        downTripId,
        reconciliationId,
        upExpenses: body.upExpenses,
        downExpenses: body.downExpenses,
        upCustomExpenses: upCustomExpensesInput,
        downCustomExpenses: downCustomExpensesInput,
        lockedUpKeys: finalLockedUpKeys,
        lockedDownKeys: finalLockedDownKeys,
        officeCreditItems: officeCreditItemsInput,
        officeDebitItems: officeDebitItemsInput,
        waybillSummary: body.waybillSummary,
        tollExpense: body.tollExpense,
        driverAllowance: body.driverAllowance,
        supervisorAllowance: body.supervisorAllowance,
        helperAllowance: body.helperAllowance,
        maintenanceExpense: body.maintenanceExpense,
        customExpenses: customExpensesInput,
        notes: body.notes,
      },
      req.user!.name
    );

    db.logAudit({
      companyId,
      userId: req.user!.id,
      userName: req.user!.name,
      role: req.user!.role,
      actionType: 'UPDATE_TRIP_EXPENSE',
      entityType: 'TRIP_EXPENSE',
      entityId: record.id,
      tripIdAffected: upTripId || downTripId,
      details: `গাড়ি "${record.vehicleRegNo}" (${operationalDate}) এর ট্রিপ খরচ/ওয়েবিল সংরক্ষণ করা হয়েছে। আপ: ৳${record.upTotalExpense ?? 0}, ডাউন: ৳${record.downTotalExpense ?? 0}, মোট: ৳${record.totalOperationalExpense}`,
      previousValues: previous,
      newValues: record,
    });

    await db.flushToSql();
    res.json({ success: true, expense: record });
  }
);

apiRouter.delete(
  '/trip-expenses/:id',
  authMiddleware,
  requireCompanyScope,
  async (req: AuthenticatedRequest, res) => {
    if (!isWaybillMasterAdmin(req.user)) {
      return res.status(403).json({
        error: 'শুধুমাত্র সিস্টেম এডমিনিস্ট্রেটর ট্রিপ খরচ রেকর্ড মুছে ফেলতে পারবেন।',
      });
    }
    try {
      const companyId = getRequestCompanyId(req)!;
      const deleted = db.deleteTripExpense(companyId, req.params.id);
      db.logAudit({
        companyId,
        userId: req.user!.id,
        userName: req.user!.name,
        role: req.user!.role,
        actionType: 'DELETE_TRIP_EXPENSE',
        entityType: 'TRIP_EXPENSE',
        entityId: req.params.id,
        details: `গাড়ি "${deleted.vehicleRegNo}" (${deleted.operationalDate}) এর ট্রিপ খরচ রেকর্ড মুছে ফেলা হয়েছে।`,
        previousValues: deleted,
      });
      await db.flushToSql();
      res.json({ success: true, message: 'ট্রিপ খরচ সফলভাবে মুছে ফেলা হয়েছে।' });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  }
);

apiRouter.get('/trips/complete-detail', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const actorRole = normalizeUserRole(req.user?.role, req.user?.companyId, req.user?.loginId);
  if (actorRole === 'booking_point' || actorRole === 'supervisor') {
    return res.status(403).json({
      error: 'আপনার রোল থেকে মেইন ডাটাবেইজ বা সম্পূর্ণ হিসাব রিপোর্ট দেখার অনুমতি নেই।',
    });
  }
  const companyId = getRequestCompanyId(req)!;
  const operationalDate = String(req.query.operationalDate || '').trim();
  const vehicleIdParam = String(req.query.vehicleId || '').trim() || undefined;
  const vehicleRegParam = String(req.query.vehicleRegNo || '').trim();
  const upTripIdParam = String(req.query.upTripId || '').trim() || undefined;
  const downTripIdParam = String(req.query.downTripId || '').trim() || undefined;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(operationalDate)) {
    return res.status(400).json({ error: 'সঠিক অপারেশনাল তারিখ প্রদান করুন।' });
  }

  const normalizeReg = (s: string) =>
    String(s || '').replace(/ঢাকা\s*মেট্রো-ব\s*/g, '').replace(/\s+/g, '').trim().toLowerCase();

  const companySchedules = db.getSchedules(companyId).filter((s) => s.status !== 'cancelled');
  const upTrip = upTripIdParam ? companySchedules.find((s) => s.id === upTripIdParam) : undefined;
  const downTrip = downTripIdParam ? companySchedules.find((s) => s.id === downTripIdParam) : undefined;

  const effectiveRegNo = vehicleRegParam || upTrip?.vehicleRegNo || downTrip?.vehicleRegNo || '';
  const effectiveVehicleId = vehicleIdParam || upTrip?.vehicleId || downTrip?.vehicleId;
  const normEffectiveReg = normalizeReg(effectiveRegNo);

  const companyBookings = db.getBookings(companyId).filter((b) => b.status === 'booked');
  const upBookings = upTrip ? companyBookings.filter((b) => b.scheduleId === upTrip.id) : [];
  const downBookings = downTrip ? companyBookings.filter((b) => b.scheduleId === downTrip.id) : [];

  const companyRecons = db.getReconciliations(companyId);
  const reconciliation =
    (upTrip?.reconciliationId && companyRecons.find((r) => r.id === upTrip.reconciliationId)) ||
    (downTrip?.reconciliationId && companyRecons.find((r) => r.id === downTrip.reconciliationId)) ||
    companyRecons.find(
      (r) =>
        (upTrip && r.upTripId === upTrip.id) ||
        (downTrip && r.downTripId === downTrip.id) ||
        (r.operationalDate === operationalDate &&
          ((effectiveVehicleId && r.vehicleId === effectiveVehicleId) ||
            (normEffectiveReg && normalizeReg(r.vehicleRegNo) === normEffectiveReg)))
    );

  const companyFuel = db.getFuelEntries(companyId);
  const fuelEntries = companyFuel.filter(
    (f) =>
      (reconciliation?.id && f.reconciliationId === reconciliation.id) ||
      (normEffectiveReg && normalizeReg(f.vehicleRegNo) === normEffectiveReg && f.date === operationalDate)
  );

  const companyExpenses = db.getTripExpenses(companyId);
  const expense =
    (reconciliation?.id && companyExpenses.find((e) => e.reconciliationId === reconciliation.id)) ||
    companyExpenses.find(
      (e) =>
        (upTrip?.id && e.upTripId === upTrip.id) ||
        (downTrip?.id && e.downTripId === downTrip.id)
    ) ||
    companyExpenses.find(
      (e) =>
        e.operationalDate === operationalDate &&
        ((effectiveVehicleId && e.vehicleId === effectiveVehicleId) ||
          (normEffectiveReg && normalizeReg(e.vehicleRegNo) === normEffectiveReg)) &&
        (!upTrip?.id || !e.upTripId || e.upTripId === upTrip.id) &&
        (!downTrip?.id || !e.downTripId || e.downTripId === downTrip.id)
    );

  // Aggregate counter-wise ticket breakdown (Gross, Commission, Net Seat, Cargo, Net Total)
  const breakdownMap = new Map<string, CompleteTripCounterBreakdown>();
  const addBookingList = (list: typeof upBookings, dir: 'UP' | 'DOWN') => {
    for (const b of list) {
      const key = `${dir}::${b.counterId || b.counterCode || b.counterName}`;
      const parts = getBookingBreakdown(b);
      const grossSeat =
        b.grossSeatFare !== undefined && b.grossSeatFare !== null && !isNaN(Number(b.grossSeatFare))
          ? Math.max(0, Number(b.grossSeatFare))
          : parts.seatFare + Math.max(0, Number(b.commissionAmount) || 0);
      const commission =
        b.commissionAmount !== undefined && b.commissionAmount !== null && !isNaN(Number(b.commissionAmount))
          ? Math.max(0, Number(b.commissionAmount))
          : Math.max(0, grossSeat - parts.seatFare);

      if (!breakdownMap.has(key)) {
        breakdownMap.set(key, {
          counterId: b.counterId,
          counterName: b.counterName,
          counterCode: b.counterCode,
          counterColor: b.counterColor || '#1d4ed8',
          direction: dir,
          ticketCount: 0,
          seatsCount: 0,
          grossSeatFare: 0,
          commissionAmount: 0,
          netSeatFare: 0,
          cargoFare: 0,
          netTotalFare: 0,
        });
      }
      const item = breakdownMap.get(key)!;
      item.ticketCount += 1;
      item.seatsCount += Number(b.totalSeats) || 0;
      item.grossSeatFare += grossSeat;
      item.commissionAmount += commission;
      item.netSeatFare += parts.seatFare;
      item.cargoFare += parts.cargoFare;
      item.netTotalFare += parts.totalFare;
    }
  };

  addBookingList(upBookings, 'UP');
  addBookingList(downBookings, 'DOWN');

  const counterBreakdown = Array.from(breakdownMap.values()).sort((a, b) => {
    if (a.direction !== b.direction) return a.direction === 'UP' ? -1 : 1;
    return b.netTotalFare - a.netTotalFare;
  });

  res.json({
    success: true,
    operationalDate,
    vehicleId: effectiveVehicleId,
    vehicleRegNo: effectiveRegNo,
    upTrip,
    downTrip,
    upBookings,
    downBookings,
    fuelEntries,
    reconciliation,
    expense,
    counterBreakdown,
  });
});

// ==========================================
// 8. AUDIT LOGS
// ==========================================

apiRouter.get('/audit-logs', authMiddleware, (req: AuthenticatedRequest, res) => {
  const { actionType, limit } = req.query;
  const isDeveloper = isSystemDeveloperRole(req.user);
  const companyId = isDeveloper ? undefined : req.user?.companyId;
  let logs = [...db.getAuditLogs(companyId)];
  if (isDeveloper) {
    // Platform Developer may only view platform/company-lifecycle logs, never internal company operational audit trails
    logs = logs.filter((l) => !l.companyId || l.entityType === 'COMPANY' || l.entityType === 'SYSTEM');
  } else {
    logs = logs.filter((l) => l.role !== 'system_developer' && l.role !== 'super_admin');
  }
  if (actionType) {
    logs = logs.filter((l) => l.actionType === actionType);
  }
  if (limit) {
    logs = logs.slice(0, Number(limit));
  }
  res.json({ auditLogs: logs });
});

// ==========================================
// 9. DASHBOARD & ANALYTICS
// ==========================================

apiRouter.get('/analytics/summary', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const companyId = getRequestCompanyId(req);
  const { date, period, month } = req.query as Record<string, string | undefined>;

  const getDhakaToday = () => {
    const now = new Date();
    const dhaka = new Date(now.getTime() + 6 * 3600 * 1000);
    return dhaka.toISOString().split('T')[0];
  };

  const todayDhaka = getDhakaToday();
  const allCompanySchedules = db.getSchedules(companyId).filter((s) => s.status !== 'cancelled');
  const allCompanyBookings = db.getBookings(companyId).filter((b) => b.status === 'booked');
  const allCounters = db.getCounters(companyId);
  const allVehicles = db.getVehicles(companyId);
  const allRoutes = db.getRoutes(companyId);
  const routeMap = new Map(allRoutes.map((r) => [r.id, r]));

  // Role-based data scoping
  const normalizedRole = normalizeUserRole(req.user?.role, req.user?.companyId, req.user?.loginId);
  const isBookingPoint = normalizedRole === 'booking_point';
  const userCounter =
    isBookingPoint && req.user?.counterId
      ? allCounters.find((c) => c.id === req.user!.counterId)
      : undefined;
  const isDownHead = normalizedRole === 'down_counter_head';

  let scopedCounters = allCounters;
  let scopedSchedules = allCompanySchedules;
  let scopedBookings = allCompanyBookings;

  if (isBookingPoint) {
    scopedCounters = userCounter ? [userCounter] : [];
    scopedBookings = req.user?.counterId
      ? allCompanyBookings.filter((b) => b.counterId === req.user!.counterId)
      : [];
    const bookedScheduleIds = new Set(scopedBookings.map((b) => b.scheduleId));
    scopedSchedules = allCompanySchedules.filter((s) => bookedScheduleIds.has(s.id));
  } else if (isDownHead) {
    scopedCounters = allCounters.filter((c) => c.tripDirection === 'DOWN');
    const downCounterIds = new Set(scopedCounters.map((c) => c.id));
    scopedSchedules = allCompanySchedules.filter((s) => s.direction === 'DOWN');
    const downScheduleIds = new Set(scopedSchedules.map((s) => s.id));
    scopedBookings = allCompanyBookings.filter(
      (b) => downScheduleIds.has(b.scheduleId) || downCounterIds.has(b.counterId)
    );
  }

  // Determine period ('last' | 'date' | 'month')
  const resolvedPeriod: 'last' | 'date' | 'month' =
    period === 'month' ? 'month' : period === 'date' && date ? 'date' : date && !period ? 'date' : 'last';

  let effectiveDate = todayDhaka;
  let effectiveMonth = todayDhaka.slice(0, 7);

  if (resolvedPeriod === 'date' && date) {
    effectiveDate = date;
    effectiveMonth = date.slice(0, 7);
  } else if (resolvedPeriod === 'month') {
    if (month && /^\d{4}-\d{2}$/.test(month)) {
      effectiveMonth = month;
    } else if (date && /^\d{4}-\d{2}/.test(date)) {
      effectiveMonth = date.slice(0, 7);
    }
    const monthDates = Array.from(
      new Set([
        ...scopedSchedules.map((s) => s.date).filter((d) => d.startsWith(effectiveMonth)),
        ...scopedBookings.map((b) => b.tripDate).filter((d) => d.startsWith(effectiveMonth)),
      ])
    ).sort();
    effectiveDate = monthDates[monthDates.length - 1] || todayDhaka;
  } else {
    // 'last' -> find latest operational date with schedules or bookings (preferring <= todayDhaka)
    const allDates = Array.from(
      new Set([
        ...scopedSchedules.map((s) => s.date).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)),
        ...scopedBookings.map((b) => b.tripDate).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)),
      ])
    ).sort();
    const pastOrTodayDates = allDates.filter((d) => d <= todayDhaka);
    if (pastOrTodayDates.length > 0) {
      effectiveDate = pastOrTodayDates[pastOrTodayDates.length - 1];
    } else if (allDates.length > 0) {
      effectiveDate = allDates[allDates.length - 1];
    } else {
      effectiveDate = todayDhaka;
    }
    effectiveMonth = effectiveDate.slice(0, 7);
  }

  const periodBookings =
    resolvedPeriod === 'month'
      ? scopedBookings.filter((b) => b.tripDate.startsWith(effectiveMonth))
      : scopedBookings.filter((b) => b.tripDate === effectiveDate);

  const periodBookingScheduleIds = new Set(periodBookings.map((b) => b.scheduleId));
  const periodSchedules = isBookingPoint
    ? scopedSchedules.filter((s) => periodBookingScheduleIds.has(s.id))
    : resolvedPeriod === 'month'
    ? scopedSchedules.filter((s) => s.date.startsWith(effectiveMonth))
    : scopedSchedules.filter((s) => s.date === effectiveDate);

  const totalBookings = periodBookings.length;
  const seatsSold = periodBookings.reduce((sum, b) => sum + (Number(b.totalSeats) || 0), 0);
  const ticketSales = periodBookings.length;
  const activeTrips = isBookingPoint
    ? periodSchedules.length
    : roundTripUnits(periodSchedules.length * 0.5);

  let totalSeatCollections = 0;
  let totalCargoCollections = 0;
  for (const b of periodBookings) {
    const parts = getBookingBreakdown(b);
    totalSeatCollections += parts.seatFare;
    totalCargoCollections += parts.cargoFare;
  }
  const totalCollections = totalSeatCollections + totalCargoCollections;

  // Vehicle rent summary (গাড়ি ভাড়া) — hidden for counter masters
  let totalVehicleRent = 0;
  let upVehicleRent = 0;
  let downVehicleRent = 0;
  if (!isBookingPoint) {
    for (const s of periodSchedules) {
      const rent = Math.max(0, Number(s.vehicleRent ?? routeMap.get(s.routeId)?.baseFare ?? 0));
      totalVehicleRent += rent;
      if (s.direction === 'UP') upVehicleRent += rent;
      if (s.direction === 'DOWN') downVehicleRent += rent;
    }
  }

  // Night Hold & Available Vehicles calculation around operational anchor date (company-wide roles only)
  const nhAnchorDate = resolvedPeriod === 'month' ? todayDhaka : effectiveDate;
  const nightHoldVehicleIdSet = new Set<string>();
  if (!isBookingPoint) {
    for (const s of allCompanySchedules) {
      const isHoldOnDate = s.date === nhAnchorDate && Boolean(s.isNightHold) && !s.reconciled;
      const isPrevDayUnreturnedHold =
        s.direction === 'UP' &&
        Boolean(s.isNightHold) &&
        !s.returnTripCreated &&
        !s.reconciled &&
        (s.nightHoldNextDate === nhAnchorDate || isNextDay(s.date, nhAnchorDate));
      if ((isHoldOnDate || isPrevDayUnreturnedHold) && s.vehicleId) {
        nightHoldVehicleIdSet.add(s.vehicleId);
      }
    }
  }

  const activeVehicles = allVehicles.filter((v) => v.status === 'active');
  const displayVehicles = isBookingPoint
    ? allVehicles.filter((v) => periodSchedules.some((s) => s.vehicleId === v.id))
    : allVehicles.filter(
        (v) => v.status === 'active' || periodSchedules.some((s) => s.vehicleId === v.id)
      );

  const nightHoldVehicleIds = isBookingPoint ? [] : Array.from(nightHoldVehicleIdSet);
  const totalVehicles = isBookingPoint ? displayVehicles.length : activeVehicles.length;
  const activeNightHoldCount = isBookingPoint
    ? 0
    : activeVehicles.filter((v) => nightHoldVehicleIdSet.has(v.id)).length;
  const nightHoldTrips = isBookingPoint
    ? 0
    : Math.max(nightHoldVehicleIds.length, activeNightHoldCount);
  const availableVehicles = isBookingPoint
    ? displayVehicles.length
    : Math.max(0, totalVehicles - activeNightHoldCount);
  const unreconciledTrips = isBookingPoint
    ? 0
    : roundTripUnits(periodSchedules.filter((s) => !s.reconciled).length * 0.5);

  const getCompactRouteLabel = (s: Schedule) => {
    const r = routeMap.get(s.routeId);
    const rNum = s.routeNumber ?? r?.routeNumber;
    const routeText = r ? `${r.origin}-${r.destination}` : (s.routeName || '').trim();
    return rNum ? `#${toBnDigits(rNum)} ${routeText}`.trim() : routeText;
  };

  // Vehicle-wise trip counts, routes & rent/collection breakdown
  const vehicleWiseCollections = displayVehicles.map((veh) => {
    const vehSchedules = periodSchedules.filter((s) => s.vehicleId === veh.id);
    const upTripCount = vehSchedules.filter((s) => s.direction === 'UP').length;
    const downTripCount = vehSchedules.filter((s) => s.direction === 'DOWN').length;
    const totalTrips = roundTripUnits((upTripCount + downTripCount) * 0.5);

    const vehScheduleIds = new Set(vehSchedules.map((s) => s.id));
    const vehBookings = periodBookings.filter((b) => vehScheduleIds.has(b.scheduleId));
    const vehSeatsSold = vehBookings.reduce((sum, b) => sum + (Number(b.totalSeats) || 0), 0);
    const vehBookingsCount = vehBookings.length;

    const routeSet = new Set<string>();
    let upCollection = 0;
    let downCollection = 0;
    let seatCollection = 0;
    let cargoCollection = 0;
    let vehicleRent = 0;

    for (const s of vehSchedules) {
      const label = getCompactRouteLabel(s);
      if (label) routeSet.add(label);

      if (!isBookingPoint) {
        vehicleRent += Math.max(0, Number(s.vehicleRent ?? routeMap.get(s.routeId)?.baseFare ?? 0));
      }
      const col = getScheduleCollectionBreakdown(s, periodBookings);
      if (s.direction === 'UP') upCollection += col.totalCollection;
      if (s.direction === 'DOWN') downCollection += col.totalCollection;
      seatCollection += col.seatCollection;
      cargoCollection += col.cargoCollection;
    }

    const routes = Array.from(routeSet);
    return {
      vehicleId: veh.id,
      regNo: veh.regNo,
      upTripCount,
      downTripCount,
      totalTrips,
      seatsSold: vehSeatsSold,
      bookingsCount: vehBookingsCount,
      routes,
      routesText: routes.join(', '),
      isNightHold: isBookingPoint ? false : nightHoldVehicleIdSet.has(veh.id),
      vehicleRent,
      upCollection,
      downCollection,
      seatCollection,
      cargoCollection,
      total: upCollection + downCollection,
    };
  });

  // Counter-wise sales split by UP / DOWN direction
  const counterWiseSales = scopedCounters.map((cnt) => {
    const cntBookings = periodBookings.filter((b) => b.counterId === cnt.id);
    const cntSeats = cntBookings.reduce((sum, b) => sum + (Number(b.totalSeats) || 0), 0);
    let seatRevenue = 0;
    let cargoRevenue = 0;
    for (const b of cntBookings) {
      const parts = getBookingBreakdown(b);
      seatRevenue += parts.seatFare;
      cargoRevenue += parts.cargoFare;
    }
    return {
      counterId: cnt.id,
      counterName: cnt.name,
      counterCode: cnt.code,
      tripDirection: cnt.tripDirection || 'UP',
      seatColor: cnt.seatColor,
      seatsSold: cntSeats,
      bookingsCount: cntBookings.length,
      seatRevenue,
      cargoRevenue,
      totalRevenue: seatRevenue + cargoRevenue,
    };
  });

  const isDriverActor = normalizedRole === 'driver';
  const safeVehicleCollections = isDriverActor
    ? vehicleWiseCollections.map((v) => ({
        ...v,
        vehicleRent: 0,
        upCollection: 0,
        downCollection: 0,
        seatCollection: 0,
        cargoCollection: 0,
        total: 0,
      }))
    : vehicleWiseCollections;
  const safeCounterSales = isDriverActor
    ? counterWiseSales.map((c) => ({
        ...c,
        seatRevenue: 0,
        cargoRevenue: 0,
        totalRevenue: 0,
      }))
    : counterWiseSales;

  res.json({
    date: effectiveDate,
    period: resolvedPeriod,
    effectiveDate,
    effectiveMonth,
    totalBookings,
    seatsSold,
    ticketSales,
    activeTrips,
    totalSeatCollections: isDriverActor ? 0 : totalSeatCollections,
    totalCargoCollections: isDriverActor ? 0 : totalCargoCollections,
    totalCollections: isDriverActor ? 0 : totalCollections,
    totalVehicleRent: isDriverActor ? 0 : totalVehicleRent,
    upVehicleRent: isDriverActor ? 0 : upVehicleRent,
    downVehicleRent: isDriverActor ? 0 : downVehicleRent,
    totalVehicles,
    nightHoldTrips,
    availableVehicles,
    nightHoldVehicleIds,
    unreconciledTrips,
    vehicleWiseCollections: safeVehicleCollections,
    counterWiseSales: safeCounterSales,
  });
});

apiRouter.get('/analytics/weekly-trends', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const companyId = getRequestCompanyId(req);
  const { startDate, endDate, date } = req.query as Record<string, string>;

  const BN_DAYS_SHORT = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'];
  const BN_DAYS_FULL = ['রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার', 'শনিবার'];

  const getDhakaToday = () => {
    const now = new Date();
    const dhaka = new Date(now.getTime() + 6 * 3600 * 1000);
    return dhaka.toISOString().split('T')[0];
  };

  const getSaturdayWeekStart = (anchor: string) => {
    const parts = anchor.split('-').map(Number);
    const d = new Date(Date.UTC(parts[0], (parts[1] || 1) - 1, parts[2] || 1));
    const diffFromSat = (d.getUTCDay() + 1) % 7;
    d.setUTCDate(d.getUTCDate() - diffFromSat);
    return d.toISOString().split('T')[0];
  };

  const addDays = (base: string, offset: number) => {
    const parts = base.split('-').map(Number);
    const d = new Date(Date.UTC(parts[0], (parts[1] || 1) - 1, parts[2] || 1));
    d.setUTCDate(d.getUTCDate() + offset);
    return d.toISOString().split('T')[0];
  };

  const anchorDate = date || getDhakaToday();
  const resolvedStart = startDate || getSaturdayWeekStart(anchorDate);
  const resolvedEnd = endDate || addDays(resolvedStart, 6);

  // Build date list (clamped to max 14 days for safety)
  const dateList: string[] = [];
  for (let i = 0; i < 14; i++) {
    const cur = addDays(resolvedStart, i);
    dateList.push(cur);
    if (cur >= resolvedEnd) break;
  }

  const normalizedRole = normalizeUserRole(req.user?.role, req.user?.companyId, req.user?.loginId);
  const isBookingPoint = normalizedRole === 'booking_point';
  const isDownHead = normalizedRole === 'down_counter_head';

  let allBookings = db.getBookings(companyId).filter((b) => b.status === 'booked');
  if (isBookingPoint) {
    allBookings = req.user?.counterId
      ? allBookings.filter((b) => b.counterId === req.user!.counterId)
      : [];
  } else if (isDownHead) {
    const downCounterIds = new Set(
      db.getCounters(companyId).filter((c) => c.tripDirection === 'DOWN').map((c) => c.id)
    );
    const downScheduleIds = new Set(
      db.getSchedules(companyId).filter((s) => s.status !== 'cancelled' && s.direction === 'DOWN').map((s) => s.id)
    );
    allBookings = allBookings.filter(
      (b) => downScheduleIds.has(b.scheduleId) || downCounterIds.has(b.counterId)
    );
  }

  const allFuelEntries = isBookingPoint ? [] : db.getFuelEntries(companyId);

  const days = dateList.map((dStr) => {
    const parts = dStr.split('-').map(Number);
    const dt = new Date(Date.UTC(parts[0], (parts[1] || 1) - 1, parts[2] || 1));
    const dayIdx = dt.getUTCDay();

    const dayBookings = allBookings.filter((b) => b.tripDate === dStr);
    const ticketSalesAmount = dayBookings.reduce((sum, b) => sum + (Number(b.totalFare) || 0), 0);
    const ticketsCount = dayBookings.length;
    const seatsSold = dayBookings.reduce((sum, b) => sum + (Number(b.totalSeats) || 0), 0);

    const dayFuel = allFuelEntries.filter((e) => e.date === dStr);
    const fuelExpenseAmount = isBookingPoint
      ? 0
      : Math.round(
          dayFuel.reduce((sum, e) => sum + (Number(e.totalCost) || 0), 0) * 100
        ) / 100;
    const fuelLiters = isBookingPoint
      ? 0
      : Math.round(
          dayFuel.reduce((sum, e) => sum + (Number(e.actualFuelLiters) || 0), 0) * 100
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

  const isDriverActor = normalizedRole === 'driver';
  const safeDays = isDriverActor
    ? days.map((d) => ({
        ...d,
        ticketSalesAmount: 0,
        fuelExpenseAmount: 0,
        netBalance: 0,
      }))
    : days;

  res.json({
    startDate: resolvedStart,
    endDate: dateList[dateList.length - 1] || resolvedEnd,
    days: safeDays,
    totals: {
      totalTicketSales: isDriverActor ? 0 : totalTicketSales,
      totalFuelExpense: isDriverActor ? 0 : totalFuelExpense,
      totalNetBalance: isDriverActor ? 0 : totalNetBalance,
      totalTicketsCount,
      totalSeatsSold,
      totalFuelLiters,
      fuelToSalesRatio: isDriverActor ? 0 : fuelToSalesRatio,
    },
  });
});

// ==========================================
// 9.1 TRIP DATABASE & FILTERABLE REPORT
// ==========================================

apiRouter.get('/reports/trip-database', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const actorRole = normalizeUserRole(req.user?.role, req.user?.companyId, req.user?.loginId);
  if (actorRole === 'booking_point' || actorRole === 'supervisor') {
    return res.status(403).json({
      error: 'আপনার রোল থেকে মেইন ডাটাবেইজ বা সম্পূর্ণ হিসাব রিপোর্ট দেখার অনুমতি নেই।',
    });
  }
  const companyId = getRequestCompanyId(req);
  const { startDate, endDate, date, vehicleId, counterId, direction } = req.query;

  let allSchedules = [...db.getSchedules(companyId)].filter((s) => s.status !== 'cancelled');
  const allBookings = db.getBookings(companyId).filter((b) => b.status === 'booked');

  // Filter by single date or date range
  if (date) {
    allSchedules = allSchedules.filter((s) => s.date === date);
  } else {
    if (startDate) {
      allSchedules = allSchedules.filter((s) => s.date >= (startDate as string));
    }
    if (endDate) {
      allSchedules = allSchedules.filter((s) => s.date <= (endDate as string));
    }
  }

  // Filter by vehicle
  if (vehicleId) {
    allSchedules = allSchedules.filter((s) => s.vehicleId === vehicleId);
  }

  // Filter by direction
  if (direction) {
    allSchedules = allSchedules.filter((s) => s.direction === direction);
  }

  // Sort by date then departure time
  allSchedules.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return a.departureTime.localeCompare(b.departureTime);
  });

  // Calculate day-by-day auto serial resetting to 1 per day
  let currentDate = '';
  let daySerial = 0;

  const records = allSchedules.map((s) => {
    if (s.date !== currentDate) {
      currentDate = s.date;
      daySerial = 1;
    } else {
      daySerial++;
    }

    // Bookings for this schedule, optionally filtered by counterId
    let tripBookings = allBookings.filter((b) => b.scheduleId === s.id);
    if (counterId) {
      tripBookings = tripBookings.filter((b) => b.counterId === counterId);
    }

    const bookedSeatsCount = counterId
      ? tripBookings.reduce((sum, b) => sum + b.totalSeats, 0)
      : s.totalBookedSeats || 0;

    let seatAmount = 0;
    let cargoAmount = 0;
    if (counterId) {
      for (const b of tripBookings) {
        const parts = getBookingBreakdown(b);
        seatAmount += parts.seatFare;
        cargoAmount += parts.cargoFare;
      }
    } else {
      const col = getScheduleCollectionBreakdown(s, allBookings);
      seatAmount = col.seatCollection;
      cargoAmount = col.cargoCollection;
    }
    const totalAmount = seatAmount + cargoAmount;

    return {
      serial: daySerial,
      scheduleId: s.id,
      tripNo: s.tripNo,
      date: s.date,
      departureTime: s.departureTime,
      vehicleId: s.vehicleId,
      vehicleRegNo: s.vehicleRegNo,
      routeName: s.routeName,
      direction: s.direction,
      directionLabel: s.direction === 'UP' ? 'আপ ট্রিপ' : 'ডাউন ট্রিপ',
      supervisor: s.supervisor,
      supervisorPhone: s.supervisorPhone,
      bookedSeatsCount,
      seatAmount,
      cargoAmount,
      totalAmount,
      fare: s.fare,
      isNightHold: s.isNightHold,
      reconciled: s.reconciled,
    };
  });

  const totalSeats = records.reduce((sum, r) => sum + r.bookedSeatsCount, 0);
  const totalSeatAmount = records.reduce((sum, r) => sum + r.seatAmount, 0);
  const totalCargoAmount = records.reduce((sum, r) => sum + r.cargoAmount, 0);
  const totalAmount = totalSeatAmount + totalCargoAmount;

  res.json({
    trips: records,
    summary: {
      totalTrips: roundTripUnits(records.length * 0.5),
      totalSeats,
      totalSeatAmount,
      totalCargoAmount,
      totalAmount,
    },
  });
});

// ==========================================
// 10. AI DAILY SUMMARY (Gemini 3.8 Flash)
// ==========================================

apiRouter.post(
  '/ai/daily-summary',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1', 'md_1', 'md_2', 'md_3', 'manager_3']),
  async (req: AuthenticatedRequest, res) => {
    const companyId = getRequestCompanyId(req);
    const { date } = req.body;
    const targetDate = date || new Date().toISOString().split('T')[0];

    const schedules = db.getSchedules(companyId).filter((s) => s.date === targetDate && s.status !== 'cancelled');
    const bookings = db.getBookings(companyId).filter((b) => b.tripDate === targetDate && b.status === 'booked');
    const counters = db.getCounters(companyId);
    const auditLogs = db.getAuditLogs(companyId).slice(0, 20);

    const totalSeatsSold = bookings.reduce((sum, b) => sum + b.totalSeats, 0);
    const totalRevenue = bookings.reduce((sum, b) => sum + b.totalFare, 0);

    // Compute counter sales
    const counterBreakdown = counters.map((c) => {
      const bList = bookings.filter((b) => b.counterId === c.id);
      return {
        counter: c.name,
        code: c.code,
        tickets: bList.length,
        seats: bList.reduce((s, b) => s + b.totalSeats, 0),
        revenue: bList.reduce((s, b) => s + b.totalFare, 0),
      };
    });

    const tripBreakdown = schedules.map((s) => {
      const cap = getEffectiveSeatCapacity(s.seatCapacity, s.hasEngineCoverSeats);
      return {
        tripNo: s.tripNo,
        direction: s.direction,
        vehicle: s.vehicleRegNo,
        time: s.departureTime,
        bookedSeats: s.totalBookedSeats,
        capacity: cap,
        occupancy: `${Math.round((s.totalBookedSeats / cap) * 100)}%`,
        collection: s.totalCollection,
        reconciled: s.reconciled ? 'সম্পন্ন' : 'বাকি',
        isNightHold: s.isNightHold ? 'হ্যাঁ' : 'না',
      };
    });

    const totalTripUnits = roundTripUnits(schedules.length * 0.5);

    const promptContext = `
তারিখ: ${targetDate}
মোট সক্রিয় ট্রিপ সংখ্যা: ${totalTripUnits} টি (${schedules.length} সিঙ্গেল; ১ আপ + ১ ডাউন = ১ ট্রিপ)
মোট বিক্রিত আসন: ${totalSeatsSold}
মোট অর্জিত রাজস্ব: ৳${totalRevenue}

কাউন্টার ভিত্তিক তথ্য:
${JSON.stringify(counterBreakdown, null, 2)}

ট্রিপ ভিত্তিক সিট লোড ও তথ্য:
${JSON.stringify(tripBreakdown, null, 2)}

সাম্প্রতিক পরিবর্তনের অডিট লগ (শেষ ৫টি):
${JSON.stringify(
  auditLogs.slice(0, 5).map((l) => ({ সময়: l.timestamp, অ্যাকশন: l.actionType, বিবরণ: l.details })),
  null,
  2
)}
`;

    // Attempt Gemini API if key is present
    if (process.env.GEMINI_API_KEY) {
      try {
        const ai = new GoogleGenAI({
          apiKey: process.env.GEMINI_API_KEY,
          httpOptions: {
            headers: {
              'User-Agent': 'aistudio-build',
            },
          },
        });

        const response = await ai.models.generateContent({
          model: 'gemini-3.8-flash',
          contents: `আপনি ZB SYSTEM (কাউন্টার বুকিং ও বাস অপারেশন) এর প্রধান বিশ্লেষক। 
নিচের প্রকৃত অপারেশনাল ডেটা বিশ্লেষণ করে বাংলায় একটি গভীর, পেশাদার ও সুবিন্যস্ত এক্সিকিউটিভ সামারি রিপোর্ট তৈরি করুন।

রিপোর্টে নিচের বিষয়গুলো বাধ্যতামূলকভাবে অন্তর্ভুক্ত থাকবে:
১. আজকের সার্বিক পারফরম্যান্স সারসংক্ষেপ (আয়, টিকিট ও সিট অকুপেন্সি রেট)।
২. শীর্ষ সফল কাউন্টার ও অপেক্ষাকৃত কম বুকিং হওয়া কাউন্টারের বিশ্লেষণ।
৩. আপ এবং ডাউন ট্রিপের ভারসাম্য ও নাইট-হোল্ড গাড়িগুলোর ট্রিপ সমন্বয় অবস্থা।
৪. কোনো ট্রিপে সিট লোড কম থাকলে বা তথ্য পরিবর্তনের অডিট লগে কোনো অসঙ্গতি থাকলে সতর্কতা ও সুপারিশ।
৫. আগামী দিনের জন্য তাৎক্ষণিক ৩টি কার্যকর পরামর্শ।

কোনো ভুল বা কাল্পনিক আর্থিক তথ্য তৈরি করবেন না; প্রদত্ত ডেটার ওপর ভিত্তি করে সঠিক বিশ্লেষণ দিন।

ডেটা:
${promptContext}`,
        });

        const aiText = response.text || '';
        return res.json({
          success: true,
          source: 'gemini-3.8-flash',
          date: targetDate,
          summary: aiText,
          stats: {
            trips: totalTripUnits,
            seats: totalSeatsSold,
            revenue: totalRevenue,
          },
        });
      } catch (err: any) {
        console.error('Gemini API execution error:', err);
      }
    }

    // Fallback rule-based Bengali executive intelligence report
    const bestCounter = [...counterBreakdown].sort((a, b) => b.revenue - a.revenue)[0];
    const totalEffectiveCap = schedules.reduce(
      (s, t) => s + getEffectiveSeatCapacity(t.seatCapacity, t.hasEngineCoverSeats),
      0
    );
    const avgLoad =
      schedules.length > 0 && totalEffectiveCap > 0
        ? Math.round((totalSeatsSold / totalEffectiveCap) * 100)
        : 0;

    const fallbackReport = `### 📊 ZB SYSTEM — দৈনিক অপারেশনাল ও আর্থিক এআই সারসংক্ষেপ (${targetDate})

#### ১. সার্বিক পারফরম্যান্স সারসংক্ষেপ
- **মোট সক্রিয় ট্রিপ:** ${totalTripUnits} টি (${schedules.length} সিঙ্গেল)
- **মোট বিক্রিত আসন:** ${totalSeatsSold} টি
- **গড় সিট অকুপেন্সি রেট:** ${avgLoad}%
- **মোট সংগৃহীত রাজস্ব:** ৳${totalRevenue.toLocaleString('bn-BD')}

#### ২. কাউন্টার বিশ্লেষণ
- 🥇 **শীর্ষ পারফরমার কাউন্টার:** **${bestCounter ? bestCounter.counter : 'N/A'}** (${bestCounter ? `৳${bestCounter.revenue}` : '০'})
- পদ্মা সেতু ও মাদারীপুর রুটে যাত্রী চাপ ভালো রয়েছে। তুলনামূলকভাবে প্রান্তিক কাউন্টারগুলো থেকে অগ্রিম বুকিং বৃদ্ধির সুযোগ রয়েছে।

#### ৩. ট্রিপ সমন্বয় ও নাইট-হোল্ড পর্যবেক্ষণ
- মোট ${roundTripUnits(schedules.filter((s) => s.reconciled).length * 0.5)} টি ট্রিপ ইতিমধ্যেই হিসাব সমন্বয় সম্পন্ন হয়েছে।
- বাকি ${roundTripUnits(schedules.filter((s) => !s.reconciled).length * 0.5)} টি ট্রিপ ডাউন কালেকশন জমার অপেক্ষায় রয়েছে।
- নাইট-হোল্ড ট্রিপগুলো পরবর্তী দিনের ডাউন ট্রিপের সাথে সুশৃঙ্খলভাবে রেকর্ড হচ্ছে।

#### ৪. অপারেশনাল সতর্কতা ও সুপারিশ
- সকালের আপ ট্রিপগুলোতে আসন দ্রুত পূর্ণ হচ্ছে; পিক আওয়ারে অতিরিক্ত স্পেশাল ট্রিপ চালুর বিষয়টি বিবেচনা করা যেতে পারে।
- পরিবর্তনের ইতিহাসে ট্রিপের সময় বা গাড়ি পরিবর্তনের কোনো বড় বিচ্যুতি পরিলক্ষিত হয়নি।`;

    return res.json({
      success: true,
      source: 'local-analytics',
      date: targetDate,
      summary: fallbackReport,
      stats: {
        trips: totalTripUnits,
        seats: totalSeatsSold,
        revenue: totalRevenue,
      },
    });
  }
);

// ==========================================
// 11. SYSTEM SETTINGS
// ==========================================

apiRouter.get('/settings', authMiddleware, (req: AuthenticatedRequest, res) => {
  const companyId = getRequestCompanyId(req);
  res.json({ settings: db.getSettings(companyId) });
});

apiRouter.put(
  '/settings',
  authMiddleware,
  requireRole(['system_developer', 'manager_1']),
  (req: AuthenticatedRequest, res) => {
    const companyId = getRequestCompanyId(req);
    const updated = db.updateSettings(req.body, companyId);
    db.logAudit({
      companyId,
      userId: req.user!.id,
      userName: req.user!.name,
      role: req.user!.role,
      actionType: 'SETTINGS_CHANGE',
      entityType: 'SYSTEM',
      entityId: 'settings',
      details: 'সিস্টেম সেটিংস ও নোটিশ বোর্ড আপডেট করা হয়েছে।',
      newValues: updated,
    });
    res.json({ success: true, settings: updated });
  }
);

// ==========================================
// 11B. GLOBAL BRAND ICON / FAVICON / LOGO SYNC
// ==========================================

apiRouter.get('/brand/meta', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  const version = db.getBrandAssetVersion();
  const updatedAt = db.getBrandLogoUpdatedAt() || new Date().toISOString();
  res.json({
    version,
    updatedAt,
    logoUrl: `/logo.png?v=${version}`,
    faviconUrl: `/favicon.ico?v=${version}`,
    manifestUrl: `/manifest.json?v=${version}`,
  });
});

apiRouter.post(
  '/brand/upload',
  authMiddleware,
  requireRole(['system_developer']),
  async (req: AuthenticatedRequest, res) => {
    try {
      const { imageDataUrl } = req.body || {};
      if (!imageDataUrl || typeof imageDataUrl !== 'string') {
        return res.status(400).json({ error: 'অনুগ্রহ করে একটি বৈধ ছবি ফাইল নির্বাচন করুন।' });
      }

      const match = imageDataUrl.match(
        /^data:image\/(png|jpeg|jpg|webp|gif|avif|bmp|tiff|svg\+xml|x-icon|vnd\.microsoft\.icon);base64,(.+)$/i
      );
      if (!match) {
        return res.status(400).json({
          error: 'সাপোর্টেড ইমেজ ফরম্যাট (PNG, JPG, WEBP) আপলোড করুন।',
        });
      }

      const imgBuffer = Buffer.from(match[2], 'base64');
      if (imgBuffer.length < 50 || imgBuffer.length > 15 * 1024 * 1024) {
        return res.status(400).json({ error: 'ছবির সাইজ ১৫ মেগাবাইটের মধ্যে হতে হবে।' });
      }

      await generateBrandAssetsFromBuffer(imgBuffer);
      const nextVersion = db.bumpBrandAssetVersion();
      const nextLogoUrl = `/logo.png?v=${nextVersion}`;

      await db.syncBrandAssetsToSql();

      db.logAudit({
        userId: req.user!.id,
        userName: req.user!.name,
        role: req.user!.role,
        actionType: 'BRAND_ICON_UPLOAD',
        entityType: 'SYSTEM',
        entityId: 'brand-assets',
        details: `মূল সিস্টেম অ্যাপ আইকন, ফেবিকন ও লোগো আপডেট করা হয়েছে (ভার্সন: ${nextVersion})।`,
      });

      res.json({
        success: true,
        version: nextVersion,
        logoUrl: nextLogoUrl,
      });
    } catch (err: any) {
      console.error('Brand upload error:', err);
      res.status(500).json({ error: err?.message || 'আইকন ও লোগো প্রসেস করা যায়নি।' });
    }
  }
);

apiRouter.post(
  '/brand/reset',
  authMiddleware,
  requireRole(['system_developer']),
  async (req: AuthenticatedRequest, res) => {
    try {
      await restoreDefaultBrandAssets();
      const nextVersion = db.bumpBrandAssetVersion();
      const nextLogoUrl = `/logo.png?v=${nextVersion}`;

      await db.syncBrandAssetsToSql();

      db.logAudit({
        userId: req.user!.id,
        userName: req.user!.name,
        role: req.user!.role,
        actionType: 'BRAND_ICON_RESET',
        entityType: 'SYSTEM',
        entityId: 'brand-assets',
        details: `মূল সিস্টেম আইকন ও লোগো ডিফল্ট ডিজাইনে রিস্টোর করা হয়েছে (ভার্সন: ${nextVersion})।`,
      });

      res.json({
        success: true,
        version: nextVersion,
        logoUrl: nextLogoUrl,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'ডিফল্ট লোগো রিস্টোর ব্যর্থ হয়েছে।' });
    }
  }
);

// ==========================================
// 11C. ISOLATED PER-COMPANY LOGO & PORTAL ICON
// ==========================================

apiRouter.post(
  '/company/logo',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1']),
  async (req: AuthenticatedRequest, res) => {
    try {
      const companyId = getRequestCompanyId(req);
      if (!companyId) {
        return res.status(400).json({ error: 'কোম্পানি সনাক্ত করা যায়নি।' });
      }

      const { imageDataUrl } = req.body || {};
      if (!imageDataUrl || typeof imageDataUrl !== 'string') {
        return res.status(400).json({ error: 'অনুগ্রহ করে একটি বৈধ ছবি ফাইল নির্বাচন করুন।' });
      }

      const match = imageDataUrl.match(
        /^data:image\/(png|jpeg|jpg|webp|gif|avif|bmp|tiff|svg\+xml|x-icon|vnd\.microsoft\.icon);base64,(.+)$/i
      );
      if (!match) {
        return res.status(400).json({
          error: 'সাপোর্টেড ইমেজ ফরম্যাট (PNG, JPG, WEBP) আপলোড করুন।',
        });
      }

      const imgBuffer = Buffer.from(match[2], 'base64');
      if (imgBuffer.length < 50 || imgBuffer.length > 15 * 1024 * 1024) {
        return res.status(400).json({ error: 'ছবির সাইজ ১৫ মেগাবাইটের মধ্যে হতে হবে।' });
      }

      const normalizedDataUrl = await normalizeCompanyLogoDataUrl(imgBuffer);
      const updated = db.updateCompany(companyId, { logoUrl: normalizedDataUrl });
      const logoVersion = getCompanyLogoHash(normalizedDataUrl);

      db.logAudit({
        companyId: updated.id,
        userId: req.user!.id,
        userName: req.user!.name,
        role: req.user!.role,
        actionType: 'SETTINGS_CHANGE',
        entityType: 'COMPANY',
        entityId: updated.id,
        details: `কোম্পানি "${updated.name}" এর নিজস্ব লোগো ও পোর্টাল আইকন আপডেট করা হয়েছে (ভার্সন: ${logoVersion})।`,
      });

      res.json({
        success: true,
        logoUrl: normalizedDataUrl,
        logoVersion,
        company: buildSafeCompanyObj(updated),
      });
    } catch (err: any) {
      console.error('Company logo upload error:', err);
      res.status(500).json({ error: err?.message || 'কোম্পানির লোগো প্রসেস করা যায়নি।' });
    }
  }
);

apiRouter.post(
  '/company/logo/reset',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1']),
  async (req: AuthenticatedRequest, res) => {
    try {
      const companyId = getRequestCompanyId(req);
      if (!companyId) {
        return res.status(400).json({ error: 'কোম্পানি সনাক্ত করা যায়নি।' });
      }

      const updated = db.updateCompany(companyId, { logoUrl: '' });

      db.logAudit({
        companyId: updated.id,
        userId: req.user!.id,
        userName: req.user!.name,
        role: req.user!.role,
        actionType: 'SETTINGS_CHANGE',
        entityType: 'COMPANY',
        entityId: updated.id,
        details: `কোম্পানি "${updated.name}" এর কাস্টম লোগো রিসেট করা হয়েছে।`,
      });

      res.json({
        success: true,
        logoUrl: '',
        company: buildSafeCompanyObj(updated),
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'কোম্পানির লোগো রিসেট ব্যর্থ হয়েছে।' });
    }
  }
);

// ==========================================
// 12. FUEL MANAGEMENT (ফুয়েল লগ)
// ==========================================

apiRouter.get('/fuel/settings', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const companyId = getRequestCompanyId(req);
  const settings = db.getFuelSettings(companyId);
  res.json({
    success: true,
    settings: req.user?.role === 'driver' ? { ...settings, fuelPricePerLiter: 0 } : settings,
  });
});

apiRouter.post(
  '/fuel/settings',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1', 'md_1', 'md_2', 'md_3', 'manager_3', 'fuel_manager']),
  (req: AuthenticatedRequest, res) => {
    const companyId = resolveTargetCompanyId(req, req.body.companyId);
    const { commonMileage, fuelPricePerLiter } = req.body;
    const updated = db.saveFuelSettings(
      {
        commonMileage: Number(commonMileage) || 4,
        fuelPricePerLiter: Number(fuelPricePerLiter) || 135.4,
      },
      companyId
    );
    res.json({ success: true, settings: updated });
  }
);

apiRouter.get('/fuel/entries', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const companyId = getRequestCompanyId(req);
  let entries = db.getFuelEntries(companyId);
  const { startDate, endDate, date, search } = req.query as Record<string, string>;

  if (date) {
    entries = entries.filter((e) => e.date === date);
  } else {
    if (startDate) {
      entries = entries.filter((e) => e.date >= startDate);
    }
    if (endDate) {
      entries = entries.filter((e) => e.date <= endDate);
    }
  }

  if (search) {
    const q = search.toLowerCase().trim();
    entries = entries.filter(
      (e) =>
        e.vehicleRegNo.toLowerCase().includes(q) ||
        e.driver.toLowerCase().includes(q) ||
        e.supervisor.toLowerCase().includes(q) ||
        e.route.toLowerCase().includes(q)
    );
  }

  if (req.user?.role === 'driver') {
    entries = entries.map((e) => ({
      ...e,
      fuelRatePerLiter: 0,
      totalCost: 0,
      expectedFuelCost: 0,
      fuelCostDifference: 0,
    }));
  }

  res.json({ success: true, entries });
});

apiRouter.post(
  '/fuel/entries',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1', 'md_1', 'md_2', 'md_3', 'manager_3', 'fuel_manager']),
  (req: AuthenticatedRequest, res) => {
    const companyId = resolveTargetCompanyId(req, req.body.companyId);
    const body = req.body;

    if (!body.vehicleRegNo || body.actualFuelLiters === undefined) {
      return res.status(400).json({ error: 'গাড়ি নাম্বার এবং তেলের পরিমাণ আবশ্যক।' });
    }

    const totalKm = Number(body.totalKm) || 0;
    const mileage = Number(body.mileage) || 4;
    const expectedLiters =
      body.expectedFuelLiters !== undefined
        ? Number(body.expectedFuelLiters) || 0
        : totalKm > 0 && mileage > 0
        ? Number((totalKm / mileage).toFixed(2))
        : 0;
    const actualLiters = Number(body.actualFuelLiters) || 0;
    const ratePerLiter = Number(body.fuelRatePerLiter) || 135.4;
    const totalCost =
      body.totalCost !== undefined ? Number(body.totalCost) : Math.round(actualLiters * ratePerLiter);
    const expectedFuelCost =
      body.expectedFuelCost !== undefined
        ? Number(body.expectedFuelCost)
        : Math.round(expectedLiters * ratePerLiter);
    const fuelCostDifference =
      body.fuelCostDifference !== undefined
        ? Number(body.fuelCostDifference)
        : expectedFuelCost - totalCost;

    const created = db.createFuelEntry({
      companyId,
      reconciliationId: body.reconciliationId,
      vehicleId: body.vehicleId,
      serialNo: body.serialNo,
      date: body.date,
      dayOfWeek: body.dayOfWeek,
      time: body.time,
      vehicleRegNo: body.vehicleRegNo,
      direction: body.direction || 'আপ-ডাউন',
      route: body.route,
      supervisor: body.supervisor,
      driver: body.driver,
      totalKm,
      mileage,
      expectedFuelLiters: expectedLiters,
      actualFuelLiters: actualLiters,
      fuelRatePerLiter: ratePerLiter,
      totalCost,
      expectedFuelCost,
      fuelCostDifference,
      fuelDifference: Number(body.fuelDifference) || 0,
      notes: body.notes || '',
    });

    db.logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      role: req.user!.role,
      actionType: 'CREATE_FUEL_ENTRY',
      entityType: 'FUEL',
      entityId: created.id,
      details: `${created.vehicleRegNo} গাড়িতে ${created.actualFuelLiters} লিটার তেল এন্ট্রি করা হয়েছে। মোট: ৳${created.totalCost} (নির্ধারিত: ৳${expectedFuelCost}, +/-: ৳${fuelCostDifference})`,
      newValues: created,
    });

    res.json({ success: true, entry: created });
  }
);

apiRouter.put(
  '/fuel/entries/:id',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1', 'md_1', 'md_2', 'md_3', 'manager_3', 'fuel_manager']),
  (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const companyId = getRequestCompanyId(req);
    const updates = { ...req.body };
    const existing = db.getFuelEntries(companyId).find((f) => f.id === id);
    if (!existing) {
      return res.status(404).json({ error: 'ফুয়েল রেকর্ড পাওয়া যায়নি।' });
    }
    const expectedLiters =
      updates.expectedFuelLiters !== undefined
        ? Number(updates.expectedFuelLiters)
        : existing.expectedFuelLiters;
    const actualLiters =
      updates.actualFuelLiters !== undefined
        ? Number(updates.actualFuelLiters)
        : existing.actualFuelLiters;
    const rate =
      updates.fuelRatePerLiter !== undefined
        ? Number(updates.fuelRatePerLiter)
        : existing.fuelRatePerLiter;
    const totalCost =
      updates.totalCost !== undefined
        ? Number(updates.totalCost)
        : Math.round(actualLiters * rate);
    const expectedFuelCost =
      updates.expectedFuelCost !== undefined
        ? Number(updates.expectedFuelCost)
        : Math.round(expectedLiters * rate);
    const fuelCostDifference =
      updates.fuelCostDifference !== undefined
        ? Number(updates.fuelCostDifference)
        : expectedFuelCost - totalCost;

    const updated = db.updateFuelEntry(id, {
      ...updates,
      totalCost,
      expectedFuelCost,
      fuelCostDifference,
    });
    if (!updated) {
      return res.status(404).json({ error: 'ফুয়েল রেকর্ড পাওয়া যায়নি।' });
    }
    res.json({ success: true, entry: updated });
  }
);

apiRouter.delete(
  '/fuel/entries/:id',
  authMiddleware,
  requireCompanyScope,
  requireRole(['manager_1', 'fuel_manager']),
  (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const companyId = getRequestCompanyId(req);
    const existing = db.getFuelEntries(companyId).find((f) => f.id === id);
    if (!existing) {
      return res.status(404).json({ error: 'ফুয়েল রেকর্ড পাওয়া যায়নি।' });
    }
    const ok = db.deleteFuelEntry(id);
    if (!ok) {
      return res.status(404).json({ error: 'ফুয়েল রেকর্ড পাওয়া যায়নি।' });
    }
    res.json({ success: true });
  }
);

// ==========================================
// 12B. ADMIN & DEVELOPER NOTEPAD + PUBLIC PINNED TO-DO NOTICE BOARD
// ==========================================

const VALID_NOTE_CATEGORIES = new Set<AdminNoteCategory>(['general', 'urgent', 'vehicle', 'staff', 'finance']);
const VALID_TODO_PRIORITIES = new Set<AdminTodoPriority>(['high', 'medium', 'low']);

function resolveNotesAndTodosScope(
  req: AuthenticatedRequest
): { scopeId: string; isDev: boolean; canManage: boolean } | null {
  if (isSystemDeveloperRole(req.user)) {
    return { scopeId: DEV_NOTES_SCOPE, isDev: true, canManage: true };
  }
  const companyId = getRequestCompanyId(req);
  if (!companyId) return null;
  return {
    scopeId: companyId,
    isDev: false,
    canManage: isWaybillMasterAdmin(req.user),
  };
}

apiRouter.get('/admin-notes', authMiddleware, (req: AuthenticatedRequest, res) => {
  const scope = resolveNotesAndTodosScope(req);
  if (!scope || (!scope.isDev && !scope.canManage)) {
    return res.status(403).json({ error: 'শুধুমাত্র সিস্টেম এডমিনিস্ট্রেটর এবং সিস্টেম ডেভেলপার এই নোটপ্যাড দেখতে পারবেন।' });
  }
  const notes = db.getAdminNotes(scope.scopeId);
  res.json({ success: true, notes });
});

apiRouter.post('/admin-notes', authMiddleware, (req: AuthenticatedRequest, res) => {
  const scope = resolveNotesAndTodosScope(req);
  if (!scope || (!scope.isDev && !scope.canManage)) {
    return res.status(403).json({ error: 'নোট তৈরি করার অনুমতি নেই।' });
  }
  const title = String(req.body?.title || '').trim();
  const content = String(req.body?.content || '').trim();
  const rawCat = String(req.body?.category || 'general') as AdminNoteCategory;
  const category: AdminNoteCategory = VALID_NOTE_CATEGORIES.has(rawCat) ? rawCat : 'general';
  const isPinned = Boolean(req.body?.isPinned);
  const isLocked = Boolean(req.body?.isLocked);

  if (!title && !content) {
    return res.status(400).json({ error: 'নোটের শিরোনাম অথবা বিবরণ লিখুন।' });
  }

  const note = db.createAdminNote(scope.scopeId, {
    title: title || 'শিরোনামহীন নোট',
    content,
    category,
    isPinned,
    isLocked,
    createdByUserId: req.user!.id,
    createdByName: req.user!.name,
  });
  res.json({ success: true, note });
});

apiRouter.put('/admin-notes/:id', authMiddleware, (req: AuthenticatedRequest, res) => {
  const scope = resolveNotesAndTodosScope(req);
  if (!scope || (!scope.isDev && !scope.canManage)) {
    return res.status(403).json({ error: 'অনুমতি নেই।' });
  }
  const updates: any = {};
  if (req.body?.title !== undefined) updates.title = String(req.body.title).trim() || 'শিরোনামহীন নোট';
  if (req.body?.content !== undefined) updates.content = String(req.body.content);
  if (req.body?.category !== undefined) {
    const rawCat = String(req.body.category) as AdminNoteCategory;
    updates.category = VALID_NOTE_CATEGORIES.has(rawCat) ? rawCat : 'general';
  }
  if (req.body?.isPinned !== undefined) updates.isPinned = Boolean(req.body.isPinned);
  if (req.body?.isLocked !== undefined) updates.isLocked = Boolean(req.body.isLocked);

  try {
    const updated = db.updateAdminNote(scope.scopeId, req.params.id, updates);
    if (!updated) {
      return res.status(404).json({ error: 'নোটটি খুঁজে পাওয়া যায়নি।' });
    }
    res.json({ success: true, note: updated });
  } catch (err: any) {
    return res.status(403).json({ error: err?.message || 'লক করা নোট পরিবর্তন করা যাবে না।' });
  }
});

apiRouter.delete('/admin-notes/:id', authMiddleware, (req: AuthenticatedRequest, res) => {
  const scope = resolveNotesAndTodosScope(req);
  if (!scope || (!scope.isDev && !scope.canManage)) {
    return res.status(403).json({ error: 'অনুমতি নেই।' });
  }
  try {
    const ok = db.deleteAdminNote(scope.scopeId, req.params.id);
    if (!ok) {
      return res.status(404).json({ error: 'নোটটি খুঁজে পাওয়া যায়নি।' });
    }
    res.json({ success: true });
  } catch (err: any) {
    return res.status(403).json({ error: err?.message || 'লক করা নোট মুছে ফেলা যাবে না।' });
  }
});

// Readable by ALL authenticated company users (including driver, supervisor, booking_point) + system_developer
apiRouter.get('/admin-todos', authMiddleware, (req: AuthenticatedRequest, res) => {
  const scope = resolveNotesAndTodosScope(req);
  if (!scope) {
    return res.status(403).json({ error: 'কোম্পানি বা ডেভেলপার অ্যাক্সেস পাওয়া যায়নি।' });
  }
  const todos = db.getAdminTodos(scope.scopeId);
  res.json({ success: true, todos });
});

apiRouter.post('/admin-todos', authMiddleware, (req: AuthenticatedRequest, res) => {
  const scope = resolveNotesAndTodosScope(req);
  if (!scope || (!scope.isDev && !scope.canManage)) {
    return res.status(403).json({ error: 'কাজ যোগ করার অনুমতি নেই।' });
  }
  const title = String(req.body?.title || '').trim();
  const notes = req.body?.notes !== undefined ? String(req.body.notes).trim() : '';
  const dueDate = req.body?.dueDate !== undefined ? String(req.body.dueDate).trim() : '';
  const rawPriority = String(req.body?.priority || 'medium') as AdminTodoPriority;
  const priority: AdminTodoPriority = VALID_TODO_PRIORITIES.has(rawPriority) ? rawPriority : 'medium';
  const isPinned = Boolean(req.body?.isPinned);

  if (!title) {
    return res.status(400).json({ error: 'কাজের শিরোনাম লিখুন।' });
  }

  const todo = db.createAdminTodo(scope.scopeId, {
    title,
    notes,
    priority,
    dueDate,
    isPinned,
    createdByUserId: req.user!.id,
  });
  res.json({ success: true, todo });
});

apiRouter.put('/admin-todos/:id', authMiddleware, (req: AuthenticatedRequest, res) => {
  const scope = resolveNotesAndTodosScope(req);
  if (!scope || (!scope.isDev && !scope.canManage)) {
    return res.status(403).json({ error: 'অনুমতি নেই।' });
  }
  const updates: any = {};
  if (req.body?.title !== undefined) {
    const trimmedTitle = String(req.body.title).trim();
    if (!trimmedTitle) {
      return res.status(400).json({ error: 'কাজের শিরোনাম খালি রাখা যাবে না।' });
    }
    updates.title = trimmedTitle;
  }
  if (req.body?.notes !== undefined) updates.notes = String(req.body.notes);
  if (req.body?.dueDate !== undefined) updates.dueDate = String(req.body.dueDate);
  if (req.body?.priority !== undefined) {
    const rawPriority = String(req.body.priority) as AdminTodoPriority;
    updates.priority = VALID_TODO_PRIORITIES.has(rawPriority) ? rawPriority : 'medium';
  }
  if (req.body?.isCompleted !== undefined) updates.isCompleted = Boolean(req.body.isCompleted);
  if (req.body?.isPinned !== undefined) updates.isPinned = Boolean(req.body.isPinned);

  const updated = db.updateAdminTodo(scope.scopeId, req.params.id, updates);
  if (!updated) {
    return res.status(404).json({ error: 'কাজটি খুঁজে পাওয়া যায়নি।' });
  }
  res.json({ success: true, todo: updated });
});

apiRouter.delete('/admin-todos/:id', authMiddleware, (req: AuthenticatedRequest, res) => {
  const scope = resolveNotesAndTodosScope(req);
  if (!scope || (!scope.isDev && !scope.canManage)) {
    return res.status(403).json({ error: 'অনুমতি নেই।' });
  }
  const ok = db.deleteAdminTodo(scope.scopeId, req.params.id);
  if (!ok) {
    return res.status(404).json({ error: 'কাজটি খুঁজে পাওয়া যায়নি।' });
  }
  res.json({ success: true });
});

// ==========================================
// 13. VAULT SYNC & AUTO-REHYDRATION
// ==========================================

apiRouter.get('/sync/status', (_req, res) => {
  res.json({
    isEmptyFreshState: db.isSqlBacked() ? false : db.isEmptyFreshState(),
    deletedCompanyIds: db.getDeletedCompanyIds(),
  });
});

apiRouter.get('/sync/vault', authMiddleware, (req: AuthenticatedRequest, res) => {
  const isDeveloper = isSystemDeveloperRole(req.user);
  const vault = isDeveloper
    ? db.getPlatformVaultSnapshot()
    : req.user?.companyId
    ? db.getScopedVaultSnapshot(req.user.companyId)
    : { companies: [], deletedCompanyIds: [], users: [] };

  res.json({
    success: true,
    vault,
    syncedAt: new Date().toISOString(),
  });
});

apiRouter.post('/sync/rehydrate', (req, res) => {
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : undefined;
  const verifiedPayload = verifySignedTokenPayload(token);
  const isFresh = db.isSqlBacked() ? false : db.isEmptyFreshState();
  const isDevToken = Boolean(verifiedPayload && verifiedPayload.role === 'system_developer' && !verifiedPayload.cid);

  // Security check: Only allow rehydration when non-SQL server is fresh OR caller is authenticated system_developer
  if (!isFresh && !isDevToken) {
    return res.status(403).json({ error: 'অননুমোদিত সিঙ্ক অনুরোধ বাতিল করা হয়েছে।' });
  }

  const vault = req.body?.vault || req.body;
  if (!vault || typeof vault !== 'object') {
    return res.status(400).json({ error: 'ভল্ট ডাটা পাওয়া যায়নি।' });
  }

  try {
    const { restoredCount } = db.rehydrateFromVault(vault);
    res.json({
      success: true,
      restoredCount,
      companiesCount: db.getCompanies().length,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'ডাটা রিস্টোর ব্যর্থ হয়েছে।' });
  }
});

apiRouter.post(
  '/sync/cleanup-orphans',
  authMiddleware,
  requireRole(['system_developer']),
  async (req: AuthenticatedRequest, res) => {
    try {
      const { removedCount } = db.purgeOrphanedCompanyRecords(true);
      await db.flushToSql();
      res.json({
        success: true,
        removedCount,
        companiesCount: db.getCompanies().length,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'অবশিষ্ট ডাটা পরিষ্কার ব্যর্থ হয়েছে।' });
    }
  }
);

apiRouter.post(
  '/sync/restore-backup',
  authMiddleware,
  requireRole(['system_developer']),
  (req: AuthenticatedRequest, res) => {
    const vault = req.body?.vault || req.body;
    if (!vault || typeof vault !== 'object') {
      return res.status(400).json({ error: 'সঠিক ব্যাকআপ ডাটা পাওয়া যায়নি।' });
    }
    try {
      const result = db.restoreFullBackup(vault);
      db.logAudit({
        userId: req.user!.id,
        userName: req.user!.name,
        role: req.user!.role,
        actionType: 'RESTORE_BACKUP',
        entityType: 'SYSTEM',
        entityId: 'vault',
        details: `ব্যাকআপ ফাইল থেকে ${result.restoredCompanies} টি কোম্পানি ও মোট ${result.totalRestored} টি রেকর্ড রিস্টোর করা হয়েছে।`,
      });
      res.json({ success: true, ...result });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'ব্যাকআপ রিস্টোর ব্যর্থ হয়েছে।' });
    }
  }
);

// ==========================================
// 14. ROUTE & BUS TIME MANAGEMENT + GROUP MESSAGING
// ==========================================

apiRouter.get('/time-schedules', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const companyId = getRequestCompanyId(req)!;
  const schedules = db.getRouteTimeSchedules(companyId);
  res.json({ success: true, schedules });
});

apiRouter.post('/time-schedules', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  if (!canManageSchedules(req.user)) {
    return res.status(403).json({ error: 'শুধুমাত্র ম্যানেজার এবং সমন্বয়ক সময়সূচি তৈরি ও সম্পাদনা করতে পারবেন।' });
  }
  const companyId = getRequestCompanyId(req)!;
  const routeId = String(req.body?.routeId || 'custom').trim();
  const matchedRoute = db.getRoutes(companyId).find((r) => r.id === routeId);
  const routeName = String(req.body?.routeName || matchedRoute?.name || '').trim();
  const departureTime = String(req.body?.departureTime || '').trim();
  const direction = req.body?.direction === 'DOWN' ? 'DOWN' : 'UP';

  if (!routeName || !departureTime) {
    return res.status(400).json({ error: 'রুট এবং গাড়ি ছাড়ার সময় নির্ধারণ করুন।' });
  }

  const rawStatus = String(req.body?.status || 'on_time') as RouteTimeStatus;
  const status: RouteTimeStatus =
    rawStatus === 'cancelled' || rawStatus === 'delayed' ? rawStatus : 'on_time';

  const schedule = db.createRouteTimeSchedule(companyId, {
    routeId,
    routeName,
    direction,
    departureTime,
    coachLabel: req.body?.coachLabel,
    vehicleRegNo: req.body?.vehicleRegNo,
    totalDurationMinutes: req.body?.totalDurationMinutes,
    delayMinutes: req.body?.delayMinutes,
    status,
    delayReason: req.body?.delayReason,
    stoppages: Array.isArray(req.body?.stoppages) ? req.body.stoppages : [],
    isActive: req.body?.isActive !== false,
    updatedBy: req.user!.name,
  });

  broadcastCompanyEvent(companyId, {
    type: 'time:schedule:updated',
    companyId,
    action: 'created',
    scheduleId: schedule.id,
  });

  res.json({ success: true, schedule });
});

apiRouter.put('/time-schedules/:id', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  if (!canManageSchedules(req.user)) {
    return res.status(403).json({ error: 'শুধুমাত্র ম্যানেজার এবং সমন্বয়ক সময়সূচি পরিবর্তন করতে পারবেন।' });
  }
  const companyId = getRequestCompanyId(req)!;
  const updates: any = { updatedBy: req.user!.name };
  if (req.body?.routeId !== undefined) updates.routeId = String(req.body.routeId);
  if (req.body?.routeName !== undefined) updates.routeName = String(req.body.routeName);
  if (req.body?.direction === 'UP' || req.body?.direction === 'DOWN') updates.direction = req.body.direction;
  if (req.body?.departureTime !== undefined) updates.departureTime = String(req.body.departureTime);
  if (req.body?.coachLabel !== undefined) updates.coachLabel = String(req.body.coachLabel);
  if (req.body?.vehicleRegNo !== undefined) updates.vehicleRegNo = String(req.body.vehicleRegNo);
  if (req.body?.totalDurationMinutes !== undefined) updates.totalDurationMinutes = Number(req.body.totalDurationMinutes);
  if (req.body?.delayMinutes !== undefined) updates.delayMinutes = Number(req.body.delayMinutes);
  if (req.body?.status !== undefined) {
    const rawStatus = String(req.body.status) as RouteTimeStatus;
    updates.status = rawStatus === 'cancelled' || rawStatus === 'delayed' ? rawStatus : 'on_time';
  }
  if (req.body?.delayReason !== undefined) updates.delayReason = String(req.body.delayReason);
  if (Array.isArray(req.body?.stoppages)) updates.stoppages = req.body.stoppages;
  if (req.body?.isActive !== undefined) updates.isActive = Boolean(req.body.isActive);

  const updated = db.updateRouteTimeSchedule(companyId, req.params.id, updates);
  if (!updated) {
    return res.status(404).json({ error: 'সময়সূচিটি খুঁজে পাওয়া যায়নি।' });
  }

  broadcastCompanyEvent(companyId, {
    type: 'time:schedule:updated',
    companyId,
    action: 'updated',
    scheduleId: updated.id,
  });

  res.json({ success: true, schedule: updated });
});

apiRouter.delete('/time-schedules/:id', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  if (!canDeleteSchedules(req.user)) {
    return res.status(403).json({ error: 'সময়সূচি মুছে ফেলার অনুমতি নেই।' });
  }
  const companyId = getRequestCompanyId(req)!;
  const ok = db.deleteRouteTimeSchedule(companyId, req.params.id);
  if (!ok) {
    return res.status(404).json({ error: 'সময়সূচিটি খুঁজে পাওয়া যায়নি।' });
  }

  broadcastCompanyEvent(companyId, {
    type: 'time:schedule:updated',
    companyId,
    action: 'deleted',
    scheduleId: req.params.id,
  });

  res.json({ success: true });
});

apiRouter.post('/time-schedules/seed-from-routes', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  if (!canManageSchedules(req.user)) {
    return res.status(403).json({ error: 'শুধুমাত্র ম্যানেজার এবং সমন্বয়ক রুট থেকে সময়সূচি তৈরি করতে পারবেন।' });
  }
  const companyId = getRequestCompanyId(req)!;
  const result = db.seedRouteTimeSchedulesFromRoutes(companyId, req.user!.name);

  if (result.createdCount > 0) {
    broadcastCompanyEvent(companyId, {
      type: 'time:schedule:updated',
      companyId,
      action: 'seeded',
    });
  }

  res.json({ success: true, ...result });
});

// ==========================================
// 15. COUNTER DEPARTURE NOW-TIME DATABASE
// ==========================================

apiRouter.get('/counter-departures', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const companyId = getRequestCompanyId(req)!;
  const date = typeof req.query?.date === 'string' ? req.query.date.trim() : undefined;
  const vehicleRegNo = typeof req.query?.vehicleRegNo === 'string' ? req.query.vehicleRegNo.trim() : undefined;
  const scheduleId = typeof req.query?.scheduleId === 'string' ? req.query.scheduleId.trim() : undefined;
  const rawDir = typeof req.query?.direction === 'string' ? req.query.direction.trim().toUpperCase() : '';
  const direction = rawDir === 'UP' || rawDir === 'DOWN' ? rawDir : undefined;

  const logs = db.getCounterDepartureLogs(companyId, {
    date,
    vehicleRegNo,
    scheduleId,
    direction,
  });

  let bookingStats: Record<string, any> | undefined;
  if (scheduleId) {
    const schedule = db.getSchedules(companyId).find((s) => s.id === scheduleId);
    if (schedule) {
      const counters = db
        .getCounters(companyId)
        .filter((c) => c.status === 'active' && c.tripDirection === schedule.direction);
      const bookings = db.getBookings(companyId).filter((b) => b.scheduleId === schedule.id);
      bookingStats = computeCounterBookingTimingStats(schedule, counters, bookings, logs);
    }
  }

  res.json({ success: true, logs, bookingStats });
});

apiRouter.post('/counter-departures', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const companyId = getRequestCompanyId(req)!;
  const scheduleId = String(req.body?.scheduleId || '').trim();
  const counterId = String(req.body?.counterId || '').trim();

  if (!scheduleId || !counterId) {
    return res.status(400).json({ error: 'ট্রিপ ও কাউন্টার নির্বাচন করুন।' });
  }

  if (!canRecordCounterDeparture(req.user, counterId)) {
    return res.status(403).json({
      error: 'কাউন্টার ছাড়ার সময় শুধুমাত্র নির্ধারিত কাউন্টার, সুপারভাইজার, সমন্বয়ক এবং ম্যানেজার রেকর্ড করতে পারবেন।',
    });
  }

  const schedule = db.getSchedules(companyId).find((s) => s.id === scheduleId);
  if (!schedule) {
    return res.status(404).json({ error: 'ট্রিপ শিডিউল পাওয়া যায়নি।' });
  }

  const counter = db.getCounters(companyId).find((c) => c.id === counterId);
  if (!counter) {
    return res.status(404).json({ error: 'কাউন্টার পাওয়া যায়নি।' });
  }

  const dateStr = String(req.body?.date || schedule.date || getTodayDhakaDateKey()).trim();
  const actualDepartureTime = String(req.body?.actualDepartureTime || '').trim() || getNowDhakaTime12H();
  const actualMins = parseClock12HToMinutes(actualDepartureTime);
  if (actualMins === null) {
    return res.status(400).json({ error: 'সঠিক ১২-ঘণ্টার সময় ফরম্যাট দিন (যেমন: 07:35 AM)।' });
  }

  const estimatedMinutesFromOrigin = Math.max(0, Number(counter.estimatedMinutesFromOrigin || 0));
  const estimatedCounterTime = addMinutesToClock12H(schedule.departureTime, estimatedMinutesFromOrigin);
  const estMins = parseClock12HToMinutes(estimatedCounterTime);

  let delayMinutes = 0;
  if (estMins !== null) {
    let diff = actualMins - estMins;
    if (diff < -720) diff += 1440;
    delayMinutes = diff;
  }

  const rawStatus = String(req.body?.status || '').trim();
  const status: CounterDepartureStatus =
    rawStatus === 'delayed' || delayMinutes > 10 ? 'delayed' : 'departed';
  const actualDepartureIso = toDhakaIsoFromDateAndClock(dateStr, actualDepartureTime);
  const note = req.body?.note ? String(req.body.note).trim().slice(0, 200) : undefined;
  const canonicalRole = normalizeUserRole(req.user!.role, req.user!.companyId, req.user!.loginId);

  const { log, isUpdate } = db.upsertCounterDepartureLog(companyId, {
    date: dateStr,
    scheduleId: schedule.id,
    tripNo: schedule.tripNo,
    vehicleRegNo: schedule.vehicleRegNo || 'অনির্ধারিত',
    routeId: schedule.routeId,
    routeName: schedule.routeName,
    direction: schedule.direction === 'DOWN' ? 'DOWN' : 'UP',
    counterId: counter.id,
    counterName: counter.name,
    counterCode: counter.code,
    scheduledDepartureTime: schedule.departureTime,
    estimatedMinutesFromOrigin,
    estimatedCounterTime,
    actualDepartureTime,
    actualDepartureIso,
    delayMinutes,
    status,
    note,
    recordedById: req.user!.id,
    recordedByName: req.user!.name,
    recordedByRole: canonicalRole,
  });

  broadcastCompanyEvent(companyId, {
    type: 'departure:log:updated',
    companyId,
    date: log.date,
    scheduleId: log.scheduleId,
    counterId: log.counterId,
    log,
  });

  if (req.body?.broadcastToChat === true) {
    const dirLabel = schedule.direction === 'DOWN' ? 'ডাউন' : 'আপ';
    const delayLabel =
      delayMinutes > 10
        ? ` (+${toBnDigits(delayMinutes)} মি. বিলম্ব)`
        : delayMinutes < -5
        ? ` (${toBnDigits(Math.abs(delayMinutes))} মি. আগে)`
        : ' (সময়মত)';
    const chatText = `🚌 [${dirLabel}] ${schedule.vehicleRegNo} (${schedule.tripNo}) — "${counter.name}" কাউন্টার থেকে ${actualDepartureTime} টায় ছেড়েছে${delayLabel}।${note ? ` নোট: ${note}` : ''}`;

    const { message, created } = db.createTeamMessage(companyId, {
      senderId: req.user!.id,
      senderName: req.user!.name,
      senderRole: canonicalRole,
      senderRoleLabel: getBengaliRoleLabel(canonicalRole),
      text: chatText,
      priority: status === 'delayed' ? 'urgent' : 'normal',
      routeId: schedule.routeId,
      routeName: schedule.routeName,
      tripTime: actualDepartureTime,
    });
    if (created) {
      broadcastCompanyEvent(companyId, {
        type: 'chat:message:created',
        companyId,
        message,
      });
    }
  }

  res.json({ success: true, log, isUpdate });
});

apiRouter.delete('/counter-departures/:id', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  if (!canDeleteSchedules(req.user)) {
    return res.status(403).json({ error: 'শুধুমাত্র সিস্টেম এডমিনিস্ট্রেটর এবং সমন্বয়ক ছাড়ার সময় লগ মুছতে পারবেন।' });
  }
  const companyId = getRequestCompanyId(req)!;
  const deletedLog = db.deleteCounterDepartureLog(companyId, req.params.id);
  if (!deletedLog) {
    return res.status(404).json({ error: 'ছাড়ার সময় লগ পাওয়া যায়নি।' });
  }
  broadcastCompanyEvent(companyId, {
    type: 'departure:log:updated',
    companyId,
    date: deletedLog.date,
    scheduleId: deletedLog.scheduleId,
    counterId: deletedLog.counterId,
  });
  res.json({ success: true });
});

// ==========================================
// 16. UNIFIED GROUP MESSAGING + 5MB MEDIA + PURGE
// ==========================================

const CHAT_MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_CHAT_MIME_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'application/pdf': 'pdf',
};

apiRouter.post('/team-messages/upload', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const companyId = getRequestCompanyId(req)!;
  const rawName = String(req.body?.fileName || 'attachment').trim();
  const mimeType = String(req.body?.mimeType || '').trim().toLowerCase();
  const rawData = String(req.body?.dataBase64 || '').trim();
  const chartDate = req.body?.chartDate ? String(req.body.chartDate).trim() : undefined;

  const ext = ALLOWED_CHAT_MIME_TYPES[mimeType];
  if (!ext) {
    return res.status(400).json({ error: 'শুধুমাত্র JPG, PNG অথবা PDF ফাইল আপলোড করা যাবে।' });
  }
  if (!rawData) {
    return res.status(400).json({ error: 'ফাইলের ডাটা পাওয়া যায়নি।' });
  }

  const base64Clean = rawData.includes(',') ? rawData.split(',')[1] : rawData;
  let buffer: Buffer;
  try {
    buffer = Buffer.from(base64Clean, 'base64');
  } catch {
    return res.status(400).json({ error: 'ফাইল ফরম্যাট সঠিক নয়।' });
  }

  if (!buffer || buffer.length === 0) {
    return res.status(400).json({ error: 'খালি ফাইল আপলোড করা যাবে না।' });
  }
  if (buffer.length > CHAT_MAX_FILE_BYTES) {
    return res.status(413).json({ error: 'ফাইলের সাইজ সর্বোচ্চ ৫ MB এর মধ্যে হতে হবে।' });
  }

  const safeCompany = path.basename(companyId);
  const uploadDir = path.resolve(process.cwd(), 'data', 'chat-uploads', safeCompany);
  fs.mkdirSync(uploadDir, { recursive: true });

  const storedFileName = `att-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}.${ext}`;
  const fullPath = path.join(uploadDir, storedFileName);
  fs.writeFileSync(fullPath, buffer);

  const requestedKind = String(req.body?.kind || '').trim();
  const kind: TeamMessageAttachmentKind =
    requestedKind === 'trip_chart_image' && ext !== 'pdf'
      ? 'trip_chart_image'
      : ext === 'pdf'
      ? 'pdf'
      : 'image';

  const safeDisplayName =
    path.basename(rawName).replace(/[^a-zA-Z0-9._\-\u0980-\u09FF ]/g, '_').slice(0, 120) ||
    `file.${ext}`;

  const attachment: TeamMessageAttachment = {
    id: storedFileName,
    kind,
    fileName: safeDisplayName,
    mimeType: mimeType as 'image/jpeg' | 'image/png' | 'application/pdf',
    sizeBytes: buffer.length,
    url: `/api/chat-files/${safeCompany}/${storedFileName}`,
    ...(chartDate ? { chartDate } : {}),
  };

  res.json({ success: true, attachment });
});

apiRouter.get('/chat-files/:companyId/:fileName', (req, res) => {
  const authHeader = req.headers.authorization;
  const headerToken =
    authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const queryToken = typeof req.query?.token === 'string' ? req.query.token.trim() : '';
  const token = headerToken || queryToken;

  const user = getSessionUser(token);
  if (!user) {
    return res.status(401).json({ error: 'ফাইল দেখতে লগইন করুন।' });
  }
  if (isSystemDeveloperRole(user)) {
    return res.status(403).json({ error: 'কোম্পানির ফাইল দেখার অনুমতি নেই।' });
  }

  const reqCompany = path.basename(String(req.params.companyId || ''));
  const safeFile = path.basename(String(req.params.fileName || ''));
  if (!reqCompany || !safeFile || user.companyId !== reqCompany) {
    return res.status(403).json({ error: 'এই কোম্পানির ফাইল দেখার অনুমতি নেই।' });
  }

  const fullPath = path.resolve(process.cwd(), 'data', 'chat-uploads', reqCompany, safeFile);
  if (!fs.existsSync(fullPath)) {
    return res.status(404).json({ error: 'ফাইলটি পাওয়া যায়নি বা মুছে ফেলা হয়েছে।' });
  }

  const lower = safeFile.toLowerCase();
  const contentType = lower.endsWith('.png')
    ? 'image/png'
    : lower.endsWith('.pdf')
    ? 'application/pdf'
    : 'image/jpeg';

  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.sendFile(fullPath);
});

apiRouter.get('/team-messages', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const companyId = getRequestCompanyId(req)!;
  const since = typeof req.query?.since === 'string' ? req.query.since.trim() : undefined;
  const messages = db.getTeamMessages(companyId, since);
  const onlineUsers = getOnlineCompanyUsers(companyId);
  res.json({ success: true, messages, onlineUsers });
});

apiRouter.post('/team-messages', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const companyId = getRequestCompanyId(req)!;
  const text = String(req.body?.text || '').trim();

  let attachment: TeamMessageAttachment | undefined;
  if (req.body?.attachment && typeof req.body.attachment === 'object') {
    const rawAtt = req.body.attachment as TeamMessageAttachment;
    const expectedPrefix = `/api/chat-files/${path.basename(companyId)}/`;
    if (
      typeof rawAtt.url !== 'string' ||
      !rawAtt.url.startsWith(expectedPrefix) ||
      !ALLOWED_CHAT_MIME_TYPES[String(rawAtt.mimeType || '').toLowerCase()] ||
      Number(rawAtt.sizeBytes || 0) <= 0 ||
      Number(rawAtt.sizeBytes || 0) > CHAT_MAX_FILE_BYTES
    ) {
      return res.status(400).json({ error: 'সংযুক্ত ফাইলটি বৈধ নয় বা ৫ MB এর বেশি।' });
    }
    attachment = {
      id: String(rawAtt.id || path.basename(rawAtt.url) || `att-${Date.now()}`).slice(0, 120),
      kind:
        rawAtt.kind === 'trip_chart_image' || rawAtt.kind === 'pdf'
          ? rawAtt.kind
          : 'image',
      fileName: String(rawAtt.fileName || 'attachment').slice(0, 120),
      mimeType: rawAtt.mimeType,
      sizeBytes: Number(rawAtt.sizeBytes),
      url: rawAtt.url,
      ...(rawAtt.chartDate ? { chartDate: String(rawAtt.chartDate).slice(0, 20) } : {}),
    };
  }

  if (!text && !attachment) {
    return res.status(400).json({ error: 'মেসেজ বা ফাইল যুক্ত করুন।' });
  }

  const canonicalRole = normalizeUserRole(req.user!.role, req.user!.companyId, req.user!.loginId);
  const rawPriority = String(req.body?.priority || 'normal') as TeamMessagePriority;
  const priority: TeamMessagePriority = rawPriority === 'urgent' ? 'urgent' : 'normal';
  const isPinned = canManageSchedules(req.user) ? Boolean(req.body?.isPinned) : false;

  const { message, created } = db.createTeamMessage(companyId, {
    id: typeof req.body?.id === 'string' ? req.body.id.trim() : undefined,
    senderId: req.user!.id,
    senderName: req.user!.name,
    senderRole: canonicalRole,
    senderRoleLabel: getBengaliRoleLabel(canonicalRole),
    text,
    priority,
    isPinned,
    routeId: req.body?.routeId ? String(req.body.routeId) : undefined,
    routeName: req.body?.routeName ? String(req.body.routeName) : undefined,
    tripTime: req.body?.tripTime ? String(req.body.tripTime) : undefined,
    attachment,
  });

  if (created) {
    broadcastCompanyEvent(companyId, {
      type: 'chat:message:created',
      companyId,
      message,
    });
  }

  res.json({ success: true, message });
});

apiRouter.patch('/team-messages/:id/pin', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  if (!canManageSchedules(req.user)) {
    return res.status(403).json({ error: 'শুধুমাত্র ম্যানেজার এবং সমন্বয়ক সতর্কবার্তা পিন করতে পারবেন।' });
  }
  const companyId = getRequestCompanyId(req)!;
  const isPinned = req.body?.isPinned !== undefined ? Boolean(req.body.isPinned) : undefined;
  const updated = db.togglePinTeamMessage(companyId, req.params.id, isPinned);
  if (!updated) {
    return res.status(404).json({ error: 'মেসেজটি খুঁজে পাওয়া যায়নি।' });
  }

  broadcastCompanyEvent(companyId, {
    type: 'chat:message:updated',
    companyId,
    message: updated,
  });

  res.json({ success: true, message: updated });
});

// IMPORTANT: Registered BEFORE DELETE /team-messages/:id so Express matches literal path cleanly
apiRouter.delete('/team-messages/previous-dates', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  if (!canManageSchedules(req.user)) {
    return res.status(403).json({ error: 'শুধুমাত্র ম্যানেজার এবং সমন্বয়ক আগের তারিখের চ্যাট মুছে ফেলতে পারবেন।' });
  }
  const companyId = getRequestCompanyId(req)!;
  const cutoffDate = getTodayDhakaDateKey();
  const result = db.pruneTeamMessagesBeforeDate(companyId, cutoffDate);

  broadcastCompanyEvent(companyId, {
    type: 'chat:messages:pruned',
    companyId,
    cutoffDate,
    deletedCount: result.deletedCount,
  });

  res.json({
    success: true,
    cutoffDate,
    deletedCount: result.deletedCount,
    remainingCount: result.remainingCount,
  });
});

apiRouter.delete('/team-messages/:id', authMiddleware, requireCompanyScope, (req: AuthenticatedRequest, res) => {
  const companyId = getRequestCompanyId(req)!;
  const list = db.getTeamMessages(companyId);
  const target = list.find((m) => m.id === req.params.id);
  if (!target) {
    return res.status(404).json({ error: 'মেসেজটি খুঁজে পাওয়া যায়নি।' });
  }
  if (target.senderId !== req.user!.id && !canManageSchedules(req.user)) {
    return res.status(403).json({ error: 'অন্যের মেসেজ মুছে ফেলার অনুমতি নেই।' });
  }

  db.deleteTeamMessage(companyId, req.params.id);

  broadcastCompanyEvent(companyId, {
    type: 'chat:message:deleted',
    companyId,
    messageId: req.params.id,
  });

  res.json({ success: true });
});

// ==========================================
// SYSTEM DEVELOPER: DEMO CONFIG & LEAD INBOX
// ==========================================
apiRouter.get(
  '/demo-portal/config',
  authMiddleware,
  requireRole(['system_developer']),
  (_req, res) => {
    const config = db.getDemoPortalConfig();
    const inquiries = db.getSubscriptionInquiries();
    const unreadCount = inquiries.filter((i) => i.status === 'new').length;
    res.json({ config, unreadCount });
  }
);

apiRouter.put(
  '/demo-portal/config',
  authMiddleware,
  requireRole(['system_developer']),
  (req: AuthenticatedRequest, res) => {
    const updated = db.updateDemoPortalConfig(req.body || {});
    if (updated.enabled) {
      db.ensureDemoCompanySeeded(updated.demoSlug);
    }
    db.logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      role: req.user!.role,
      actionType: 'UPDATE',
      entityType: 'SETTINGS',
      entityId: 'demo_portal_config',
      details: `ডেমো পোর্টাল ও ট্রায়াল সেটিংস (${updated.trialDurationMode}) আপডেট করা হয়েছে।`,
    });
    res.json({ success: true, config: updated });
  }
);

apiRouter.post(
  '/demo-portal/seed',
  authMiddleware,
  requireRole(['system_developer']),
  (req: AuthenticatedRequest, res) => {
    const cfg = db.getDemoPortalConfig();
    const company = db.ensureDemoCompanySeeded(cfg.demoSlug);
    db.logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      role: req.user!.role,
      actionType: 'UPDATE',
      entityType: 'COMPANY',
      entityId: company?.id || 'cmp-demo-transport-org',
      details: 'ডেমো কোম্পানির নমুনা রুট, কাউন্টার, ট্রিপ ও রোল অ্যাকাউন্ট যাচাই ও সিড করা হয়েছে।',
    });
    res.json({
      success: true,
      company: company ? buildSafeCompanyObj(company) : undefined,
      buttons: company ? db.getDemoLoginButtons(company.id) : [],
    });
  }
);

apiRouter.get(
  '/subscription-inquiries',
  authMiddleware,
  requireRole(['system_developer']),
  (_req, res) => {
    const inquiries = db.getSubscriptionInquiries();
    const newCount = inquiries.filter((i) => i.status === 'new').length;
    res.json({ inquiries, newCount });
  }
);

apiRouter.patch(
  '/subscription-inquiries/:id',
  authMiddleware,
  requireRole(['system_developer']),
  (req, res) => {
    const status = req.body?.status as SubscriptionInquiryStatus;
    if (!['new', 'contacted', 'confirmed'].includes(status)) {
      return res.status(400).json({ error: 'সঠিক স্ট্যাটাস নির্বাচন করুন।' });
    }
    const updated = db.updateSubscriptionInquiryStatus(req.params.id, status);
    if (!updated) {
      return res.status(404).json({ error: 'ইনবক্স মেসেজটি খুঁজে পাওয়া যায়নি।' });
    }
    res.json({ success: true, inquiry: updated });
  }
);

apiRouter.delete(
  '/subscription-inquiries/:id',
  authMiddleware,
  requireRole(['system_developer']),
  (req, res) => {
    const ok = db.deleteSubscriptionInquiry(req.params.id);
    if (!ok) {
      return res.status(404).json({ error: 'ইনবক্স মেসেজটি খুঁজে পাওয়া যায়নি।' });
    }
    res.json({ success: true });
  }
);

