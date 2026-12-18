import { and, eq, inArray, like, notInArray, notLike } from 'drizzle-orm';
import { sqlDb, isSqlConfigured } from './index.ts';
import {
  companies,
  deletedCompanies,
  users,
  supervisors,
  drivers,
  counters,
  vehicles,
  routes,
  schedules,
  bookings,
  reconciliations,
  fuelEntries,
  auditLogs,
  appConfigs,
} from './schema.ts';
import type {
  Company,
  UserRole,
  Counter,
  Vehicle,
  RouteItem,
  Schedule,
  Booking,
  Reconciliation,
  AuditLog,
  SystemSettings,
  Supervisor,
  Driver,
  FuelEntry,
  FuelSettings,
  SeatCapacity,
  TripDirection,
  TripChartTemplate,
  SavedTripChart,
  TripExpenseRecord,
  RouteTimeSchedule,
  TeamMessage,
  CounterGeoPoint,
  CounterRouteMeta,
  CounterDepartureLog,
  DemoPortalConfig,
  SubscriptionInquiry,
} from '../types/index.ts';

export interface SqlDatabasePayload {
  companies: Array<Company & { adminPinHash: string; adminPinSalt: string }>;
  deletedCompanyIds?: string[];
  users: Array<{
    id: string;
    uid?: string;
    loginId: string;
    email?: string;
    name: string;
    role: UserRole;
    companyId?: string;
    companyName?: string;
    counterId?: string;
    counterName?: string;
    counterCode?: string;
    counterColor?: string;
    counterType?: 'master_booking' | 'road_booking';
    phone: string;
    status: 'active' | 'inactive';
    pinHash: string;
    pinSalt: string;
    passwordHash?: string;
    passwordSalt?: string;
    createdAt: string;
  }>;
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
  routeTimeSchedules?: Record<string, RouteTimeSchedule[]>;
  teamMessages?: Record<string, TeamMessage[]>;
  counterGeoMeta?: Record<string, Record<string, CounterGeoPoint>>;
  counterRouteMeta?: Record<string, Record<string, CounterRouteMeta>>;
  counterDepartureLogs?: Record<string, CounterDepartureLog[]>;
  demoPortalConfig?: DemoPortalConfig;
  subscriptionInquiries?: SubscriptionInquiry[];
}

const REVISION_KEY = 'db_revision';
const PLATFORM_SETTINGS_KEY = 'platform_settings';
const COMPANY_SETTINGS_KEY = 'company_settings';
const FUEL_SETTINGS_KEY = 'fuel_settings';
const TRIP_CHART_TEMPLATES_KEY = 'trip_chart_templates';
const SAVED_TRIP_CHARTS_KEY = 'saved_trip_charts';
const TRIP_EXPENSES_KEY = 'trip_expenses';
const ROUTE_TIME_SCHEDULES_KEY = 'route_time_schedules';
const TEAM_MESSAGES_KEY = 'team_messages';
const COUNTER_GEO_META_KEY = 'counter_geo_metadata';
const COUNTER_ROUTE_META_KEY = 'counter_route_metadata';
const COUNTER_DEPARTURE_LOGS_KEY = 'counter_departure_logs';
const DEMO_PORTAL_CONFIG_KEY = 'demo_portal_config';
const SUBSCRIPTION_INQUIRIES_KEY = 'subscription_inquiries';
const BRAND_ASSET_PREFIX = 'brand_asset:';

let localRevision: string | null = null;
let loadedOnce = false;
const lastSectionDigests = new Map<string, string>();

function digest(value: unknown): string {
  return JSON.stringify(value);
}

async function syncRows<T extends { id: string }>(
  tx: Parameters<Parameters<typeof sqlDb.transaction>[0]>[0],
  table: any,
  idColumn: any,
  items: T[],
  mapRow: (item: T) => Record<string, any>,
  digestKey: string,
  forceAll: boolean,
  preserveFilter?: any
) {
  const nextDigest = digest(items);
  if (!forceAll && lastSectionDigests.get(digestKey) === nextDigest) {
    return;
  }

  if (items.length === 0) {
    if (preserveFilter) {
      await tx.delete(table).where(preserveFilter);
    } else {
      await tx.delete(table);
    }
    lastSectionDigests.set(digestKey, nextDigest);
    return;
  }

  const ids = items.map((item) => item.id);
  if (preserveFilter) {
    await tx.delete(table).where(and(notInArray(idColumn, ids), preserveFilter));
  } else {
    await tx.delete(table).where(notInArray(idColumn, ids));
  }

  for (const item of items) {
    const mapped = mapRow(item);
    const { id: _ignoredId, ...updateFields } = mapped;
    await tx
      .insert(table)
      .values(mapped)
      .onConflictDoUpdate({
        target: idColumn,
        set: updateFields,
      });
  }

  lastSectionDigests.set(digestKey, nextDigest);
}

export async function getRemoteSqlRevision(): Promise<string | null> {
  if (!isSqlConfigured()) return null;
  try {
    const rows = await sqlDb
      .select()
      .from(appConfigs)
      .where(eq(appConfigs.key, REVISION_KEY));
    if (rows.length === 0) return null;
    const val = rows[0].value as { rev?: string } | null;
    return val?.rev || null;
  } catch (error) {
    console.error('Database revision query failed:', error);
    throw new Error('Database revision check failed.', { cause: error });
  }
}

export async function loadFullSnapshotFromSql(): Promise<{
  snapshot: SqlDatabasePayload;
  revision: string;
  brandAssets: Record<string, string>;
}> {
  try {
    const [
      compRows,
      delRows,
      userRows,
      supRows,
      drvRows,
      cntRows,
      vehRows,
      rtRows,
      schRows,
      bkRows,
      recRows,
      fuelRows,
      auditRows,
      cfgRows,
    ] = await Promise.all([
      sqlDb.select().from(companies),
      sqlDb.select().from(deletedCompanies),
      sqlDb.select().from(users),
      sqlDb.select().from(supervisors),
      sqlDb.select().from(drivers),
      sqlDb.select().from(counters),
      sqlDb.select().from(vehicles),
      sqlDb.select().from(routes),
      sqlDb.select().from(schedules),
      sqlDb.select().from(bookings),
      sqlDb.select().from(reconciliations),
      sqlDb.select().from(fuelEntries),
      sqlDb.select().from(auditLogs),
      sqlDb.select().from(appConfigs),
    ]);

    let settings: SystemSettings = {
      companyName: 'Transport Organization Management System',
      subTitle: 'কাউন্টার বুকিং ও ট্রিপ ইনফরমেশন',
      hotline: '01711-000000',
      defaultFare: 550,
      noticeText: '',
      currency: '৳',
      timezone: 'Asia/Dhaka',
      brandAssetVersion: 2026112701,
    };
    let companySettings: Record<string, SystemSettings> = {};
    let fuelSettings: Record<string, FuelSettings> = {};
    let tripChartTemplates: Record<string, TripChartTemplate> = {};
    let savedTripCharts: Record<string, SavedTripChart[]> = {};
    let tripExpenses: Record<string, TripExpenseRecord[]> = {};
    let routeTimeSchedules: Record<string, RouteTimeSchedule[]> = {};
    let teamMessages: Record<string, TeamMessage[]> = {};
    let counterGeoMeta: Record<string, Record<string, CounterGeoPoint>> = {};
    let counterRouteMeta: Record<string, Record<string, CounterRouteMeta>> = {};
    let counterDepartureLogs: Record<string, CounterDepartureLog[]> = {};
    let demoPortalConfig: DemoPortalConfig | undefined = undefined;
    let subscriptionInquiries: SubscriptionInquiry[] = [];
    let revision = 'rev-0';
    const brandAssets: Record<string, string> = {};

    for (const cfg of cfgRows) {
      if (cfg.key === PLATFORM_SETTINGS_KEY && cfg.value) {
        settings = { ...settings, ...(cfg.value as SystemSettings) };
      } else if (cfg.key === COMPANY_SETTINGS_KEY && cfg.value) {
        companySettings = cfg.value as Record<string, SystemSettings>;
      } else if (cfg.key === FUEL_SETTINGS_KEY && cfg.value) {
        fuelSettings = cfg.value as Record<string, FuelSettings>;
      } else if (cfg.key === TRIP_CHART_TEMPLATES_KEY && cfg.value) {
        tripChartTemplates = cfg.value as Record<string, TripChartTemplate>;
      } else if (cfg.key === SAVED_TRIP_CHARTS_KEY && cfg.value) {
        savedTripCharts = cfg.value as Record<string, SavedTripChart[]>;
      } else if (cfg.key === TRIP_EXPENSES_KEY && cfg.value) {
        tripExpenses = cfg.value as Record<string, TripExpenseRecord[]>;
      } else if (cfg.key === ROUTE_TIME_SCHEDULES_KEY && cfg.value) {
        routeTimeSchedules = cfg.value as Record<string, RouteTimeSchedule[]>;
      } else if (cfg.key === TEAM_MESSAGES_KEY && cfg.value) {
        teamMessages = cfg.value as Record<string, TeamMessage[]>;
      } else if (cfg.key === COUNTER_GEO_META_KEY && cfg.value) {
        counterGeoMeta = cfg.value as Record<string, Record<string, CounterGeoPoint>>;
      } else if (cfg.key === COUNTER_ROUTE_META_KEY && cfg.value) {
        counterRouteMeta = cfg.value as Record<string, Record<string, CounterRouteMeta>>;
      } else if (cfg.key === COUNTER_DEPARTURE_LOGS_KEY && cfg.value) {
        counterDepartureLogs = cfg.value as Record<string, CounterDepartureLog[]>;
      } else if (cfg.key === DEMO_PORTAL_CONFIG_KEY && cfg.value) {
        demoPortalConfig = cfg.value as DemoPortalConfig;
      } else if (cfg.key === SUBSCRIPTION_INQUIRIES_KEY && Array.isArray(cfg.value)) {
        subscriptionInquiries = cfg.value as SubscriptionInquiry[];
      } else if (cfg.key === REVISION_KEY && cfg.value) {
        revision = (cfg.value as { rev?: string })?.rev || revision;
      } else if (cfg.key.startsWith(BRAND_ASSET_PREFIX) && cfg.value) {
        const fname = cfg.key.slice(BRAND_ASSET_PREFIX.length);
        const b64 = (cfg.value as { base64?: string })?.base64;
        if (fname && b64) brandAssets[fname] = b64;
      }
    }

    const snapshot: SqlDatabasePayload = {
      companies: compRows.map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug || undefined,
        companyCode: c.companyCode || undefined,
        logoUrl: c.logoUrl || undefined,
        address: c.address,
        phone: c.phone,
        subscriptionExpiry: c.subscriptionExpiry,
        adminLoginId: c.adminLoginId,
        adminPinHash: c.adminPinHash,
        adminPinSalt: c.adminPinSalt,
        adminCredentialClaimed: Boolean(c.adminCredentialClaimed),
        loginConfig: c.loginConfig || undefined,
        status: (c.status as Company['status']) || 'active',
        createdAt: c.createdAt,
      })),
      deletedCompanyIds: delRows.map((d) => d.id),
      users: userRows.map((u) => ({
        id: u.id,
        uid: u.uid || undefined,
        loginId: u.loginId,
        email: u.email || undefined,
        name: u.name,
        role: u.role as UserRole,
        companyId: u.companyId || undefined,
        companyName: u.companyName || undefined,
        counterId: u.counterId || undefined,
        counterName: u.counterName || undefined,
        counterCode: u.counterCode || undefined,
        counterColor: u.counterColor || undefined,
        counterType: (u.counterType as 'master_booking' | 'road_booking') || undefined,
        phone: u.phone,
        status: (u.status as 'active' | 'inactive') || 'active',
        pinHash: u.pinHash,
        pinSalt: u.pinSalt,
        passwordHash: u.passwordHash || undefined,
        passwordSalt: u.passwordSalt || undefined,
        createdAt: u.createdAt,
      })),
      supervisors: supRows.map((s) => ({
        id: s.id,
        companyId: s.companyId || undefined,
        name: s.name,
        phone: s.phone || undefined,
        status: (s.status as 'active' | 'inactive') || 'active',
        totalTrips: s.totalTrips ?? undefined,
        createdAt: s.createdAt,
      })),
      drivers: drvRows.map((d) => ({
        id: d.id,
        companyId: d.companyId || undefined,
        name: d.name,
        phone: d.phone || undefined,
        status: (d.status as 'active' | 'inactive') || 'active',
        totalTrips: d.totalTrips ?? undefined,
        createdAt: d.createdAt,
      })),
      counters: cntRows.map((c) => {
        const cmpId = c.companyId || '';
        const routeMeta = cmpId ? counterRouteMeta[cmpId]?.[c.id] : undefined;
        const cleanRouteIds = Array.isArray(routeMeta?.routeIds)
          ? routeMeta!.routeIds.filter((rid) => typeof rid === 'string' && rid.trim().length > 0)
          : undefined;
        const serialNum =
          typeof routeMeta?.serialNumber === 'number' && Number.isFinite(routeMeta.serialNumber)
            ? routeMeta.serialNumber
            : undefined;
        return {
          id: c.id,
          companyId: c.companyId || undefined,
          name: c.name,
          code: c.code,
          counterType: c.counterType as Counter['counterType'],
          tripDirection: c.tripDirection as Counter['tripDirection'],
          address: c.address,
          phone: c.phone,
          seatColor: c.seatColor,
          passengerFare: c.passengerFare ?? undefined,
          commissionPercent: c.commissionPercent ?? undefined,
          ...(serialNum !== undefined ? { serialNumber: serialNum } : {}),
          ...(cleanRouteIds && cleanRouteIds.length > 0 ? { routeIds: cleanRouteIds } : {}),
          status: (c.status as 'active' | 'inactive') || 'active',
          createdAt: c.createdAt,
        };
      }),
      vehicles: vehRows.map((v) => ({
        id: v.id,
        companyId: v.companyId || undefined,
        regNo: v.regNo,
        seatCapacity: v.seatCapacity as SeatCapacity,
        hasEngineCoverSeats: Boolean(v.hasEngineCoverSeats),
        ownerName: v.ownerName,
        ownerPhone: v.ownerPhone || undefined,
        driverName: v.driverName || undefined,
        model: v.model || undefined,
        status: (v.status as Vehicle['status']) || 'active',
        notes: v.notes || undefined,
        createdAt: v.createdAt,
      })),
      routes: rtRows.map((r) => ({
        id: r.id,
        companyId: r.companyId || undefined,
        routeNumber: r.routeNumber ?? undefined,
        name: r.name,
        origin: r.origin,
        destination: r.destination,
        intermediateStops: Array.isArray(r.intermediateStops) ? r.intermediateStops : [],
        direction: r.direction as TripDirection,
        baseFare: r.baseFare ?? undefined,
        distanceKm: r.distanceKm ?? undefined,
        status: (r.status as 'active' | 'inactive') || 'active',
        createdAt: r.createdAt,
      })),
      schedules: schRows.map((s) => ({
        id: s.id,
        companyId: s.companyId || undefined,
        tripNo: s.tripNo,
        date: s.date,
        departureTime: s.departureTime,
        vehicleId: s.vehicleId,
        vehicleRegNo: s.vehicleRegNo,
        vehicleOwnerName: s.vehicleOwnerName || undefined,
        tripSequenceOnDay: s.tripSequenceOnDay ?? undefined,
        tripSequenceLabel: s.tripSequenceLabel || undefined,
        seatCapacity: s.seatCapacity as SeatCapacity,
        hasEngineCoverSeats: Boolean(s.hasEngineCoverSeats),
        checkerCounterSeats: s.checkerCounterSeats ?? undefined,
        checkerRoadSeats: s.checkerRoadSeats ?? undefined,
        checkerUpdatedAt: s.checkerUpdatedAt || undefined,
        checkerUpdatedBy: s.checkerUpdatedBy || undefined,
        routeId: s.routeId,
        routeNumber: s.routeNumber ?? undefined,
        routeName: s.routeName,
        supervisor: s.supervisor,
        supervisorPhone: s.supervisorPhone || undefined,
        driver: s.driver || undefined,
        direction: s.direction as TripDirection,
        fare: s.fare,
        vehicleRent: s.vehicleRent ?? undefined,
        isNightHold: Boolean(s.isNightHold),
        nightHoldNextDate: s.nightHoldNextDate || undefined,
        status: (s.status as Schedule['status']) || 'scheduled',
        reconciled: Boolean(s.reconciled),
        reconciliationId: s.reconciliationId || undefined,
        totalBookedSeats: s.totalBookedSeats,
        totalSeatCollection: s.totalSeatCollection ?? undefined,
        totalCargoCollection: s.totalCargoCollection ?? undefined,
        totalCollection: s.totalCollection,
        linkedTripId: s.linkedTripId || undefined,
        returnTripCreated: s.returnTripCreated ?? undefined,
        roundTripPairTripNo: s.roundTripPairTripNo || undefined,
        lastTripUpdateAt: s.lastTripUpdateAt || undefined,
        lastTripUpdateReason: s.lastTripUpdateReason || undefined,
        createdAt: s.createdAt,
        updatedAt: s.updatedAt,
      })),
      bookings: bkRows.map((b) => ({
        id: b.id,
        companyId: b.companyId || undefined,
        ticketNo: b.ticketNo,
        scheduleId: b.scheduleId,
        tripNo: b.tripNo,
        tripDate: b.tripDate,
        tripTime: b.tripTime,
        vehicleRegNo: b.vehicleRegNo,
        routeName: b.routeName,
        direction: b.direction as TripDirection,
        counterId: b.counterId,
        counterName: b.counterName,
        counterCode: b.counterCode,
        counterColor: b.counterColor,
        bookedByUserId: b.bookedByUserId,
        bookedByUserName: b.bookedByUserName,
        passengerName: b.passengerName,
        passengerPhone: b.passengerPhone,
        boardingPoint: b.boardingPoint,
        destination: b.destination,
        seatNumbers: Array.isArray(b.seatNumbers) ? b.seatNumbers : [],
        totalSeats: b.totalSeats,
        farePerSeat: b.farePerSeat,
        grossSeatFare: b.grossSeatFare ?? undefined,
        commissionPercent: b.commissionPercent ?? undefined,
        commissionAmount: b.commissionAmount ?? undefined,
        seatFare: b.seatFare ?? undefined,
        cargoFare: b.cargoFare ?? undefined,
        grossTotalFare: b.grossTotalFare ?? undefined,
        totalFare: b.totalFare,
        status: (b.status as Booking['status']) || 'booked',
        bookedAt: b.bookedAt,
        printedCount: b.printedCount,
        lastPrintedAt: b.lastPrintedAt || undefined,
      })),
      reconciliations: recRows.map((r) => ({
        id: r.id,
        companyId: r.companyId || undefined,
        reconNo: r.reconNo,
        operationalDate: r.operationalDate,
        vehicleId: r.vehicleId,
        vehicleRegNo: r.vehicleRegNo,
        routeName: r.routeName,
        supervisor: r.supervisor,
        driver: r.driver || undefined,
        upTripId: r.upTripId || undefined,
        upTripNo: r.upTripNo || undefined,
        downTripId: r.downTripId || undefined,
        downTripNo: r.downTripNo || undefined,
        upSeatCollection: r.upSeatCollection ?? undefined,
        upCargoCollection: r.upCargoCollection ?? undefined,
        upCollection: r.upCollection,
        downSeatCollection: r.downSeatCollection ?? undefined,
        downCargoCollection: r.downCargoCollection ?? undefined,
        downCollection: r.downCollection,
        totalSeatCollection: r.totalSeatCollection ?? undefined,
        totalCargoCollection: r.totalCargoCollection ?? undefined,
        combinedCollection: r.combinedCollection,
        upVehicleRent: r.upVehicleRent ?? undefined,
        downVehicleRent: r.downVehicleRent ?? undefined,
        totalVehicleRent: r.totalVehicleRent ?? undefined,
        status: (r.status as Reconciliation['status']) || 'completed',
        isNightHoldMatch: Boolean(r.isNightHoldMatch),
        notes: r.notes || undefined,
        reconciledBy: r.reconciledBy,
        reconciledAt: r.reconciledAt,
      })),
      fuelEntries: fuelRows.map((f) => ({
        id: f.id,
        companyId: f.companyId || undefined,
        reconciliationId: f.reconciliationId || undefined,
        vehicleId: f.vehicleId || undefined,
        serialNo: f.serialNo || undefined,
        date: f.date,
        dayOfWeek: f.dayOfWeek,
        time: f.time,
        vehicleRegNo: f.vehicleRegNo,
        direction: f.direction,
        route: f.route,
        supervisor: f.supervisor,
        driver: f.driver,
        totalKm: f.totalKm,
        mileage: f.mileage,
        expectedFuelLiters: f.expectedFuelLiters,
        actualFuelLiters: f.actualFuelLiters,
        fuelRatePerLiter: f.fuelRatePerLiter,
        totalCost: f.totalCost,
        expectedFuelCost: f.expectedFuelCost ?? undefined,
        fuelCostDifference: f.fuelCostDifference ?? undefined,
        fuelDifference: f.fuelDifference,
        notes: f.notes || undefined,
        createdAt: f.createdAt,
      })),
      auditLogs: auditRows
        .map((a) => ({
          id: a.id,
          companyId: a.companyId || undefined,
          timestamp: a.timestamp,
          userId: a.userId,
          userName: a.userName,
          role: a.role,
          actionType: a.actionType,
          entityType: a.entityType,
          entityId: a.entityId,
          details: a.details,
          tripIdAffected: a.tripIdAffected || undefined,
          previousValues: a.previousValues ?? undefined,
          newValues: a.newValues ?? undefined,
        }))
        .sort((a, b) => (b.timestamp > a.timestamp ? 1 : -1)),
      settings,
      companySettings,
      fuelSettings,
      tripChartTemplates,
      savedTripCharts,
      tripExpenses,
      routeTimeSchedules,
      teamMessages,
      counterGeoMeta,
      counterRouteMeta,
      counterDepartureLogs,
      demoPortalConfig,
      subscriptionInquiries,
    };

    localRevision = revision;
    loadedOnce = true;

    lastSectionDigests.set('companies', digest(snapshot.companies));
    lastSectionDigests.set('deletedCompanies', digest(snapshot.deletedCompanyIds || []));
    lastSectionDigests.set('users', digest(snapshot.users));
    lastSectionDigests.set('supervisors', digest(snapshot.supervisors));
    lastSectionDigests.set('drivers', digest(snapshot.drivers));
    lastSectionDigests.set('counters', digest(snapshot.counters));
    lastSectionDigests.set('vehicles', digest(snapshot.vehicles));
    lastSectionDigests.set('routes', digest(snapshot.routes));
    lastSectionDigests.set('schedules', digest(snapshot.schedules));
    lastSectionDigests.set('bookings', digest(snapshot.bookings));
    lastSectionDigests.set('reconciliations', digest(snapshot.reconciliations));
    lastSectionDigests.set('fuelEntries', digest(snapshot.fuelEntries || []));
    lastSectionDigests.set('auditLogs', digest(snapshot.auditLogs));
    lastSectionDigests.set('settings', digest(snapshot.settings));
    lastSectionDigests.set('companySettings', digest(snapshot.companySettings || {}));
    lastSectionDigests.set('fuelSettings', digest(snapshot.fuelSettings || {}));
    lastSectionDigests.set('tripChartTemplates', digest(snapshot.tripChartTemplates || {}));
    lastSectionDigests.set('savedTripCharts', digest(snapshot.savedTripCharts || {}));
    lastSectionDigests.set('tripExpenses', digest(snapshot.tripExpenses || {}));
    lastSectionDigests.set('routeTimeSchedules', digest(snapshot.routeTimeSchedules || {}));
    lastSectionDigests.set('teamMessages', digest(snapshot.teamMessages || {}));
    lastSectionDigests.set('counterGeoMeta', digest(snapshot.counterGeoMeta || {}));
    lastSectionDigests.set('counterRouteMeta', digest(snapshot.counterRouteMeta || {}));
    lastSectionDigests.set('counterDepartureLogs', digest(snapshot.counterDepartureLogs || {}));
    lastSectionDigests.set('demoPortalConfig', digest(snapshot.demoPortalConfig || null));
    lastSectionDigests.set('subscriptionInquiries', digest(snapshot.subscriptionInquiries || []));

    return { snapshot, revision, brandAssets };
  } catch (error) {
    console.error('Database load failed:', error);
    throw new Error('Failed to load application data from database.', { cause: error });
  }
}

export async function persistFullSnapshotToSql(
  snapshot: SqlDatabasePayload,
  forceAll: boolean = false
): Promise<string> {
  if (!isSqlConfigured()) return localRevision || 'local';
  const nextRevision = `rev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const nowIso = new Date().toISOString();

  try {
    await sqlDb.transaction(async (tx) => {
      await syncRows(
        tx,
        companies,
        companies.id,
        snapshot.companies || [],
        (c) => ({
          id: c.id,
          name: c.name,
          slug: c.slug ?? null,
          companyCode: c.companyCode ?? null,
          logoUrl: c.logoUrl ?? null,
          address: c.address || '',
          phone: c.phone || '',
          subscriptionExpiry: c.subscriptionExpiry,
          adminLoginId: c.adminLoginId || '',
          adminPinHash: c.adminPinHash || '',
          adminPinSalt: c.adminPinSalt || '',
          adminCredentialClaimed: Boolean(c.adminCredentialClaimed),
          loginConfig: c.loginConfig ?? null,
          status: c.status || 'active',
          createdAt: c.createdAt,
        }),
        'companies',
        forceAll
      );

      const deletedItems = (snapshot.deletedCompanyIds || []).map((id) => ({ id }));
      await syncRows(
        tx,
        deletedCompanies,
        deletedCompanies.id,
        deletedItems,
        (d) => ({
          id: d.id,
          deletedAt: nowIso,
        }),
        'deletedCompanies',
        forceAll
      );

      const incomingUids = (snapshot.users || [])
        .map((u) => u.uid)
        .filter((uid): uid is string => Boolean(uid));
      if (incomingUids.length > 0) {
        await tx
          .delete(users)
          .where(and(like(users.id, 'usr-fb-%'), inArray(users.uid, incomingUids)));
      }

      await syncRows(
        tx,
        users,
        users.id,
        snapshot.users || [],
        (u) => ({
          id: u.id,
          uid: u.uid ?? null,
          loginId: u.loginId,
          email: u.email ?? null,
          name: u.name,
          role: u.role,
          companyId: u.companyId ?? null,
          companyName: u.companyName ?? null,
          counterId: u.counterId ?? null,
          counterName: u.counterName ?? null,
          counterCode: u.counterCode ?? null,
          counterColor: u.counterColor ?? null,
          counterType: u.counterType ?? null,
          phone: u.phone || '',
          status: u.status || 'active',
          pinHash: u.pinHash || '',
          pinSalt: u.pinSalt || '',
          passwordHash: u.passwordHash ?? null,
          passwordSalt: u.passwordSalt ?? null,
          createdAt: u.createdAt,
        }),
        'users',
        forceAll,
        notLike(users.id, 'usr-fb-%')
      );

      await syncRows(
        tx,
        supervisors,
        supervisors.id,
        snapshot.supervisors || [],
        (s) => ({
          id: s.id,
          companyId: s.companyId ?? null,
          name: s.name,
          phone: s.phone ?? null,
          status: s.status || 'active',
          totalTrips: s.totalTrips ?? 0,
          createdAt: s.createdAt,
        }),
        'supervisors',
        forceAll
      );

      await syncRows(
        tx,
        drivers,
        drivers.id,
        snapshot.drivers || [],
        (d) => ({
          id: d.id,
          companyId: d.companyId ?? null,
          name: d.name,
          phone: d.phone ?? null,
          status: d.status || 'active',
          totalTrips: d.totalTrips ?? 0,
          createdAt: d.createdAt,
        }),
        'drivers',
        forceAll
      );

      await syncRows(
        tx,
        counters,
        counters.id,
        snapshot.counters || [],
        (c) => ({
          id: c.id,
          companyId: c.companyId ?? null,
          name: c.name,
          code: c.code,
          counterType: c.counterType,
          tripDirection: c.tripDirection,
          address: c.address || '',
          phone: c.phone || '',
          seatColor: c.seatColor,
          passengerFare: c.passengerFare ?? null,
          commissionPercent: c.commissionPercent ?? null,
          status: c.status || 'active',
          createdAt: c.createdAt,
        }),
        'counters',
        forceAll
      );

      await syncRows(
        tx,
        vehicles,
        vehicles.id,
        snapshot.vehicles || [],
        (v) => ({
          id: v.id,
          companyId: v.companyId ?? null,
          regNo: v.regNo,
          seatCapacity: v.seatCapacity,
          hasEngineCoverSeats: Boolean(v.hasEngineCoverSeats),
          ownerName: v.ownerName,
          ownerPhone: v.ownerPhone ?? null,
          driverName: v.driverName ?? null,
          model: v.model ?? null,
          status: v.status || 'active',
          notes: v.notes ?? null,
          createdAt: v.createdAt,
        }),
        'vehicles',
        forceAll
      );

      await syncRows(
        tx,
        routes,
        routes.id,
        snapshot.routes || [],
        (r) => ({
          id: r.id,
          companyId: r.companyId ?? null,
          routeNumber: r.routeNumber ?? null,
          name: r.name,
          origin: r.origin,
          destination: r.destination,
          intermediateStops: Array.isArray(r.intermediateStops) ? r.intermediateStops : [],
          direction: r.direction,
          baseFare: r.baseFare ?? null,
          distanceKm: r.distanceKm ?? null,
          status: r.status || 'active',
          createdAt: r.createdAt,
        }),
        'routes',
        forceAll
      );

      await syncRows(
        tx,
        schedules,
        schedules.id,
        snapshot.schedules || [],
        (s) => ({
          id: s.id,
          companyId: s.companyId ?? null,
          tripNo: s.tripNo,
          date: s.date,
          departureTime: s.departureTime,
          vehicleId: s.vehicleId,
          vehicleRegNo: s.vehicleRegNo,
          vehicleOwnerName: s.vehicleOwnerName ?? null,
          tripSequenceOnDay: s.tripSequenceOnDay ?? null,
          tripSequenceLabel: s.tripSequenceLabel ?? null,
          seatCapacity: s.seatCapacity,
          hasEngineCoverSeats: Boolean(s.hasEngineCoverSeats),
          checkerCounterSeats: s.checkerCounterSeats ?? null,
          checkerRoadSeats: s.checkerRoadSeats ?? null,
          checkerUpdatedAt: s.checkerUpdatedAt ?? null,
          checkerUpdatedBy: s.checkerUpdatedBy ?? null,
          routeId: s.routeId,
          routeNumber: s.routeNumber ?? null,
          routeName: s.routeName,
          supervisor: s.supervisor,
          supervisorPhone: s.supervisorPhone ?? null,
          driver: s.driver ?? null,
          direction: s.direction,
          fare: s.fare,
          vehicleRent: s.vehicleRent ?? null,
          isNightHold: Boolean(s.isNightHold),
          nightHoldNextDate: s.nightHoldNextDate ?? null,
          status: s.status || 'scheduled',
          reconciled: Boolean(s.reconciled),
          reconciliationId: s.reconciliationId ?? null,
          totalBookedSeats: s.totalBookedSeats || 0,
          totalSeatCollection: s.totalSeatCollection ?? null,
          totalCargoCollection: s.totalCargoCollection ?? null,
          totalCollection: s.totalCollection || 0,
          linkedTripId: s.linkedTripId ?? null,
          returnTripCreated: s.returnTripCreated ?? null,
          roundTripPairTripNo: s.roundTripPairTripNo ?? null,
          lastTripUpdateAt: s.lastTripUpdateAt ?? null,
          lastTripUpdateReason: s.lastTripUpdateReason ?? null,
          createdAt: s.createdAt,
          updatedAt: s.updatedAt,
        }),
        'schedules',
        forceAll
      );

      await syncRows(
        tx,
        bookings,
        bookings.id,
        snapshot.bookings || [],
        (b) => ({
          id: b.id,
          companyId: b.companyId ?? null,
          ticketNo: b.ticketNo,
          scheduleId: b.scheduleId,
          tripNo: b.tripNo,
          tripDate: b.tripDate,
          tripTime: b.tripTime,
          vehicleRegNo: b.vehicleRegNo,
          routeName: b.routeName,
          direction: b.direction,
          counterId: b.counterId,
          counterName: b.counterName,
          counterCode: b.counterCode,
          counterColor: b.counterColor,
          bookedByUserId: b.bookedByUserId,
          bookedByUserName: b.bookedByUserName,
          passengerName: b.passengerName,
          passengerPhone: b.passengerPhone,
          boardingPoint: b.boardingPoint,
          destination: b.destination,
          seatNumbers: Array.isArray(b.seatNumbers) ? b.seatNumbers : [],
          totalSeats: b.totalSeats,
          farePerSeat: b.farePerSeat,
          grossSeatFare: b.grossSeatFare ?? null,
          commissionPercent: b.commissionPercent ?? null,
          commissionAmount: b.commissionAmount ?? null,
          seatFare: b.seatFare ?? null,
          cargoFare: b.cargoFare ?? null,
          grossTotalFare: b.grossTotalFare ?? null,
          totalFare: b.totalFare,
          status: b.status || 'booked',
          bookedAt: b.bookedAt,
          printedCount: b.printedCount || 0,
          lastPrintedAt: b.lastPrintedAt ?? null,
        }),
        'bookings',
        forceAll
      );

      await syncRows(
        tx,
        reconciliations,
        reconciliations.id,
        snapshot.reconciliations || [],
        (r) => ({
          id: r.id,
          companyId: r.companyId ?? null,
          reconNo: r.reconNo,
          operationalDate: r.operationalDate,
          vehicleId: r.vehicleId,
          vehicleRegNo: r.vehicleRegNo,
          routeName: r.routeName,
          supervisor: r.supervisor,
          driver: r.driver ?? null,
          upTripId: r.upTripId ?? null,
          upTripNo: r.upTripNo ?? null,
          downTripId: r.downTripId ?? null,
          downTripNo: r.downTripNo ?? null,
          upSeatCollection: r.upSeatCollection ?? null,
          upCargoCollection: r.upCargoCollection ?? null,
          upCollection: r.upCollection,
          downSeatCollection: r.downSeatCollection ?? null,
          downCargoCollection: r.downCargoCollection ?? null,
          downCollection: r.downCollection,
          totalSeatCollection: r.totalSeatCollection ?? null,
          totalCargoCollection: r.totalCargoCollection ?? null,
          combinedCollection: r.combinedCollection,
          upVehicleRent: r.upVehicleRent ?? null,
          downVehicleRent: r.downVehicleRent ?? null,
          totalVehicleRent: r.totalVehicleRent ?? null,
          status: r.status || 'completed',
          isNightHoldMatch: Boolean(r.isNightHoldMatch),
          notes: r.notes ?? null,
          reconciledBy: r.reconciledBy,
          reconciledAt: r.reconciledAt,
        }),
        'reconciliations',
        forceAll
      );

      await syncRows(
        tx,
        fuelEntries,
        fuelEntries.id,
        snapshot.fuelEntries || [],
        (f) => ({
          id: f.id,
          companyId: f.companyId ?? null,
          reconciliationId: f.reconciliationId ?? null,
          vehicleId: f.vehicleId ?? null,
          serialNo: f.serialNo ?? null,
          date: f.date,
          dayOfWeek: f.dayOfWeek,
          time: f.time,
          vehicleRegNo: f.vehicleRegNo,
          direction: f.direction,
          route: f.route,
          supervisor: f.supervisor,
          driver: f.driver,
          totalKm: f.totalKm,
          mileage: f.mileage,
          expectedFuelLiters: f.expectedFuelLiters,
          actualFuelLiters: f.actualFuelLiters,
          fuelRatePerLiter: f.fuelRatePerLiter,
          totalCost: f.totalCost,
          expectedFuelCost: f.expectedFuelCost ?? null,
          fuelCostDifference: f.fuelCostDifference ?? null,
          fuelDifference: f.fuelDifference,
          notes: f.notes ?? null,
          createdAt: f.createdAt,
        }),
        'fuelEntries',
        forceAll
      );

      await syncRows(
        tx,
        auditLogs,
        auditLogs.id,
        (snapshot.auditLogs || []).slice(0, 500),
        (a) => ({
          id: a.id,
          companyId: a.companyId ?? null,
          timestamp: a.timestamp,
          userId: a.userId,
          userName: a.userName,
          role: a.role,
          actionType: a.actionType,
          entityType: a.entityType,
          entityId: a.entityId,
          details: a.details,
          tripIdAffected: a.tripIdAffected ?? null,
          previousValues: a.previousValues ?? null,
          newValues: a.newValues ?? null,
        }),
        'auditLogs',
        forceAll
      );

      const upsertConfig = async (key: string, value: unknown, digestKey: string) => {
        const d = digest(value);
        if (!forceAll && lastSectionDigests.get(digestKey) === d) return;
        await tx
          .insert(appConfigs)
          .values({ key, value: value as any, updatedAt: nowIso })
          .onConflictDoUpdate({
            target: appConfigs.key,
            set: { value: value as any, updatedAt: nowIso },
          });
        lastSectionDigests.set(digestKey, d);
      };

      await upsertConfig(PLATFORM_SETTINGS_KEY, snapshot.settings, 'settings');
      await upsertConfig(COMPANY_SETTINGS_KEY, snapshot.companySettings || {}, 'companySettings');
      await upsertConfig(FUEL_SETTINGS_KEY, snapshot.fuelSettings || {}, 'fuelSettings');
      await upsertConfig(TRIP_CHART_TEMPLATES_KEY, snapshot.tripChartTemplates || {}, 'tripChartTemplates');
      await upsertConfig(SAVED_TRIP_CHARTS_KEY, snapshot.savedTripCharts || {}, 'savedTripCharts');
      await upsertConfig(TRIP_EXPENSES_KEY, snapshot.tripExpenses || {}, 'tripExpenses');
      await upsertConfig(ROUTE_TIME_SCHEDULES_KEY, snapshot.routeTimeSchedules || {}, 'routeTimeSchedules');
      await upsertConfig(TEAM_MESSAGES_KEY, snapshot.teamMessages || {}, 'teamMessages');
      await upsertConfig(COUNTER_GEO_META_KEY, snapshot.counterGeoMeta || {}, 'counterGeoMeta');
      await upsertConfig(COUNTER_ROUTE_META_KEY, snapshot.counterRouteMeta || {}, 'counterRouteMeta');
      await upsertConfig(COUNTER_DEPARTURE_LOGS_KEY, snapshot.counterDepartureLogs || {}, 'counterDepartureLogs');
      if (snapshot.demoPortalConfig) {
        await upsertConfig(DEMO_PORTAL_CONFIG_KEY, snapshot.demoPortalConfig, 'demoPortalConfig');
      }
      await upsertConfig(SUBSCRIPTION_INQUIRIES_KEY, snapshot.subscriptionInquiries || [], 'subscriptionInquiries');

      await tx
        .insert(appConfigs)
        .values({ key: REVISION_KEY, value: { rev: nextRevision }, updatedAt: nowIso })
        .onConflictDoUpdate({
          target: appConfigs.key,
          set: { value: { rev: nextRevision }, updatedAt: nowIso },
        });
    });

    localRevision = nextRevision;
    loadedOnce = true;
    return nextRevision;
  } catch (error) {
    console.error('Database save transaction failed:', error);
    throw new Error('Failed to save data to Cloud SQL database.', { cause: error });
  }
}

export async function saveBrandAssetsToSql(assets: Record<string, string>): Promise<void> {
  if (!isSqlConfigured()) return;
  const nowIso = new Date().toISOString();
  try {
    await sqlDb.transaction(async (tx) => {
      for (const [filename, base64] of Object.entries(assets)) {
        const key = `${BRAND_ASSET_PREFIX}${filename}`;
        await tx
          .insert(appConfigs)
          .values({ key, value: { base64 }, updatedAt: nowIso })
          .onConflictDoUpdate({
            target: appConfigs.key,
            set: { value: { base64 }, updatedAt: nowIso },
          });
      }
    });
  } catch (error) {
    console.error('Failed to persist brand assets to Cloud SQL:', error);
    throw new Error('Failed to store brand assets in database.', { cause: error });
  }
}

export function getSqlSyncState() {
  return { localRevision, loadedOnce };
}

export function markSqlStateLoaded(rev: string) {
  localRevision = rev;
  loadedOnce = true;
}
