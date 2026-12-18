export type CompanyAuthMode = 'pin_only' | 'password_only' | 'both';

export interface CompanyLoginConfig {
  authMode: CompanyAuthMode;
  requireCompanyCodeOnGlobal: boolean;
  customHeadline?: string;
  customNotice?: string;
}

export interface Company {
  id: string;
  name: string;
  slug?: string;
  companyCode?: string;
  logoUrl?: string;
  address: string;
  phone: string;
  subscriptionExpiry: string; // YYYY-MM-DD
  adminLoginId: string;
  adminCredentialClaimed?: boolean;
  loginConfig?: CompanyLoginConfig;
  status: 'active' | 'expired' | 'suspended';
  createdAt: string;
}

export type UserRole =
  | 'system_developer'
  | 'manager_1'
  | 'md_1'
  | 'md_2'
  | 'md_3'
  | 'manager_2'
  | 'manager_3'
  | 'advisor'
  | 'booking_point'
  | 'coordinator'
  | 'down_counter_head'
  | 'fuel_manager'
  | 'checker'
  | 'supervisor'
  | 'driver'
  | 'master_admin'
  | 'moderator'
  | 'super_admin'
  | 'company_admin';

export interface User {
  id: string;
  loginId: string;
  email?: string;
  name: string;
  role: UserRole;
  companyId?: string;
  companyName?: string;
  company?: {
    id?: string;
    name: string;
    slug?: string;
    companyCode?: string;
    logoUrl?: string;
    address?: string;
    phone?: string;
    subscriptionExpiry?: string;
    loginConfig?: CompanyLoginConfig;
    status?: string;
  };
  counterId?: string;
  counterName?: string;
  counterCode?: string;
  counterColor?: string;
  counterType?: 'master_booking' | 'road_booking';
  phone: string;
  status: 'active' | 'inactive';
  isCredentialHidden?: boolean;
  hasPassword?: boolean;
  hasPin?: boolean;
  needsCredentialSetup?: boolean;
  createdAt: string;
}

export interface CompanySummaryStats {
  id: string;
  name: string;
  slug?: string;
  companyCode?: string;
  logoUrl?: string;
  phone: string;
  adminLoginId: string;
  subscriptionExpiry: string;
  status: 'active' | 'expired' | 'suspended';
  vehiclesCount: number;
  routesCount: number;
  supervisorsCount: number;
  driversCount: number;
  todayTripsCount: number;
}

// Supervisor is strictly a name/profile directory without login credentials
export interface Supervisor {
  id: string;
  companyId?: string;
  name: string;
  phone?: string;
  status: 'active' | 'inactive';
  totalTrips?: number; // Total completed/reconciled full trips
  rank?: number;
  createdAt: string;
}

// Driver is strictly a name/profile directory without login credentials
export interface Driver {
  id: string;
  companyId?: string;
  name: string;
  phone?: string;
  status: 'active' | 'inactive';
  totalTrips?: number; // Total completed/reconciled full trips
  rank?: number;
  createdAt: string;
}

export type CounterType = 'master_booking' | 'road_booking';
export type CounterDirection = 'UP' | 'DOWN'; // strictly UP (আপ কাউন্টার) or DOWN (ডাউন কাউন্টার)

export interface Counter {
  id: string;
  companyId?: string;
  name: string;
  code: string;
  serialNumber?: number; // কাউন্টার সিরিয়াল নম্বর (0, 1, 2, 3 ... 10)
  counterType: CounterType; // 'master_booking' or 'road_booking'
  tripDirection: CounterDirection; // 'UP' (আপ ট্রিপ) or 'DOWN' (ডাউন ট্রিপ)
  address: string;
  phone: string;
  seatColor: string; // HEX color code
  passengerFare?: number; // কাউন্টার অনুযায়ী যাত্রী ভাড়া (প্রতি সিট)
  commissionPercent?: number; // কাউন্টার কমিশন (%)
  status: 'active' | 'inactive';
  /** @deprecated Legacy field kept only for cleanup migration */
  isSystemFixed?: boolean;
  routeIds?: string[]; // নির্দিষ্ট রুট আইডি তালিকা (যে রুটগুলোর জন্য এই কাউন্টার প্রযোজ্য)
  lat?: number; // Google Maps Latitude
  lng?: number; // Google Maps Longitude
  estimatedMinutesFromOrigin?: number; // Google Maps Route Directions ETA (minutes from origin)
  estimatedDistanceKm?: number; // Google Maps Route Directions cumulative distance (km)
  createdAt: string;
}

export interface CounterGeoPoint {
  lat?: number;
  lng?: number;
  estimatedMinutesFromOrigin?: number;
  estimatedDistanceKm?: number;
  updatedAt?: string;
}

export interface CounterRouteMeta {
  routeIds?: string[];
  serialNumber?: number;
  updatedAt?: string;
}

export type SeatCapacity = 40 | 42 | 44 | 45 | 46;

export interface Vehicle {
  id: string;
  companyId?: string;
  regNo: string;
  seatCapacity: SeatCapacity;
  hasEngineCoverSeats?: boolean; // ইঞ্জিন কাভারে অতিরিক্ত ৬টি সিট (E-1 থেকে E-6)
  ownerName: string; // গাড়ি মালিকের নাম
  ownerPhone?: string; // মালিকের ফোন নম্বর
  driverName?: string; // ড্রাইভারের নাম
  model?: string; // ঐচ্ছিক
  status: 'active' | 'maintenance' | 'inactive';
  notes?: string;
  createdAt: string;
}

export interface RouteItem {
  id: string;
  companyId?: string;
  routeNumber?: number; // রুট নং (১, ২, ৩...)
  name: string;
  origin: string;
  destination: string;
  intermediateStops: string[];
  direction: 'UP' | 'DOWN'; // strictly UP (আপ রুট) or DOWN (ডাউন রুট)
  baseFare?: number;
  distanceKm?: number;
  status: 'active' | 'inactive';
  createdAt: string;
}

export type TripDirection = 'UP' | 'DOWN'; // UP: Madaripur to Dest, DOWN: Dest to Madaripur

export interface Schedule {
  id: string;
  companyId?: string;
  tripNo: string;
  date: string; // YYYY-MM-DD
  departureTime: string; // e.g. "06:30 AM"
  vehicleId: string;
  vehicleRegNo: string;
  vehicleOwnerName?: string; // গাড়ি মালিকের নাম
  tripSequenceOnDay?: number; // একই দিনে এই গাড়ির ট্রিপ নম্বর (১, ২, ৩...)
  tripSequenceLabel?: string; // '১ম ট্রিপ', '২য় ট্রিপ', '৩য় ট্রিপ'...
  seatCapacity: SeatCapacity;
  hasEngineCoverSeats?: boolean; // ইঞ্জিন কাভারে অতিরিক্ত ৬টি সিট (E-1 থেকে E-6)
  checkerCounterSeats?: number; // চেকার এন্ট্রি: কাউন্টার বুকিং যাত্রী সংখ্যা
  checkerRoadSeats?: number; // চেকার এন্ট্রি: রোড বুকিং যাত্রী সংখ্যা
  checkerUpdatedAt?: string;
  checkerUpdatedBy?: string;
  routeId: string;
  routeNumber?: number; // রুট নং (১, ২, ৩...)
  routeName: string;
  supervisor: string;
  supervisorPhone?: string;
  driver?: string; // ড্রাইভারের নাম
  direction: TripDirection;
  fare: number;
  vehicleRent?: number;
  isNightHold: boolean;
  nightHoldNextDate?: string; // YYYY-MM-DD for linked next-day down trip
  status: 'scheduled' | 'running' | 'completed' | 'cancelled';
  reconciled: boolean;
  reconciliationId?: string;
  totalBookedSeats: number;
  totalSeatCollection?: number; // শুধুমাত্র সিট বুকিং টাকা
  totalCargoCollection?: number; // শুধুমাত্র মালের ভাড়া টাকা
  totalCollection: number; // সিট বুকিং + মালের ভাড়া মোট টাকা
  linkedTripId?: string; // রাউন্ড ট্রিপ পেয়ার আইডি
  returnTripCreated?: boolean; // আপ ট্রিপের ফিরতি ট্রিপ তৈরি হয়েছে কিনা
  roundTripPairTripNo?: string; // পেয়ার করা ফিরতি ট্রিপের ট্রিপ নম্বর
  lastTripUpdateAt?: string;
  lastTripUpdateReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduleDetail {
  schedule: Schedule;
  bookings: Booking[];
  validSeats?: string[];
  seats?: Record<string, any>;
}

export interface Booking {
  id: string;
  companyId?: string;
  ticketNo: string;
  scheduleId: string;
  tripNo: string;
  tripDate: string;
  tripTime: string;
  vehicleRegNo: string;
  routeName: string;
  direction: TripDirection;
  counterId: string;
  counterName: string;
  counterCode: string;
  counterColor: string;
  bookedByUserId: string;
  bookedByUserName: string;
  passengerName: string;
  passengerPhone: string;
  boardingPoint: string;
  destination: string;
  seatNumbers: string[];
  totalSeats: number;
  farePerSeat: number;
  grossSeatFare?: number; // যাত্রীর প্রদানকৃত সিট ভাড়া (কমিশন বাদ দেওয়ার আগে)
  commissionPercent?: number; // কাউন্টার কমিশন (%)
  commissionAmount?: number; // কর্তনকৃত কমিশন টাকা
  seatFare?: number; // নিট সিট বুকিং ভাড়া (ডাটাবেইজ জমা)
  cargoFare?: number; // মালের ভাড়া (ম্যানুয়াল)
  grossTotalFare?: number; // টিকিটে প্রদর্শিত যাত্রীর প্রদানকৃত মোট টাকা
  totalFare: number; // নিট সিট ভাড়া + মালের ভাড়া (ডাটাবেইজ মোট)
  status: 'booked' | 'cancelled';
  bookedAt: string;
  printedCount: number;
  lastPrintedAt?: string;
}

export interface Reconciliation {
  id: string;
  companyId?: string;
  reconNo: string;
  operationalDate: string;
  vehicleId: string;
  vehicleRegNo: string;
  routeName: string;
  supervisor: string;
  driver?: string;
  upTripId?: string;
  upTripNo?: string;
  downTripId?: string;
  downTripNo?: string;
  upSeatCollection?: number;
  upCargoCollection?: number;
  upCollection: number;
  downSeatCollection?: number;
  downCargoCollection?: number;
  downCollection: number;
  totalSeatCollection?: number;
  totalCargoCollection?: number;
  combinedCollection: number; // upCollection + downCollection
  upVehicleRent?: number;
  downVehicleRent?: number;
  totalVehicleRent?: number;
  status: 'completed' | 'pending' | 'flagged';
  isNightHoldMatch: boolean;
  notes?: string;
  reconciledBy: string;
  reconciledAt: string;
}

export interface AuditLog {
  id: string;
  companyId?: string;
  timestamp: string;
  userId: string;
  userName: string;
  role: string;
  actionType: string;
  entityType: string;
  entityId: string;
  details: string;
  tripIdAffected?: string;
  previousValues?: any;
  newValues?: any;
}

export interface TripExpenseCategoryConfig {
  id: string;
  label: string;
  legacyKey?:
    | 'tollExpense'
    | 'driverAllowance'
    | 'supervisorAllowance'
    | 'helperAllowance'
    | 'maintenanceExpense';
  defaultUpAmount?: number;
  defaultDownAmount?: number;
  isUpLocked?: boolean;
  isDownLocked?: boolean;
  enabled: boolean;
  order: number;
}

export type WaybillSide = 'credit' | 'debit';

export interface WaybillOfficePresetItem {
  id: string;
  side: WaybillSide;
  title: string;
  defaultAmount: number;
  isLocked: boolean;
  enabled: boolean;
  order: number;
}

export interface SystemSettings {
  companyName: string;
  subTitle: string;
  hotline: string;
  defaultFare: number;
  noticeText: string;
  currency: string;
  timezone: string;
  brandAssetVersion?: number;
  brandLogoUpdatedAt?: string;
  tripExpenseCategories?: TripExpenseCategoryConfig[];
  waybillOfficePresets?: WaybillOfficePresetItem[];
}

export interface AnalyticsVehicleRow {
  vehicleId?: string;
  regNo: string;
  upTripCount: number;
  downTripCount: number;
  totalTrips: number;
  seatsSold?: number;
  bookingsCount?: number;
  routes: string[];
  routesText: string;
  isNightHold?: boolean;
  vehicleRent: number;
  upCollection: number;
  downCollection: number;
  seatCollection?: number;
  cargoCollection?: number;
  total: number;
}

export interface AnalyticsCounterRow {
  counterId?: string;
  counterName: string;
  counterCode: string;
  tripDirection?: 'UP' | 'DOWN';
  seatColor: string;
  seatsSold: number;
  bookingsCount?: number;
  seatRevenue?: number;
  cargoRevenue?: number;
  totalRevenue: number;
}

export interface AnalyticsSummary {
  period?: 'last' | 'date' | 'month';
  effectiveDate?: string;
  effectiveMonth?: string;
  totalBookings: number;
  seatsSold: number;
  ticketSales: number;
  activeTrips: number;
  totalVehicleRent?: number;
  upVehicleRent?: number;
  downVehicleRent?: number;
  totalVehicles?: number;
  nightHoldTrips?: number;
  availableVehicles?: number;
  nightHoldVehicleIds?: string[];
  totalSeatCollections?: number;
  totalCargoCollections?: number;
  totalCollections: number;
  unreconciledTrips: number;
  vehicleWiseCollections: AnalyticsVehicleRow[];
  counterWiseSales: AnalyticsCounterRow[];
}

export interface WeeklyTrendDay {
  date: string; // YYYY-MM-DD
  dayShortBn: string;
  dayFullBn: string;
  ticketSalesAmount: number;
  ticketsCount: number;
  seatsSold: number;
  fuelExpenseAmount: number;
  fuelLiters: number;
  netBalance: number;
}

export interface WeeklyTrendsSummary {
  startDate: string;
  endDate: string;
  days: WeeklyTrendDay[];
  totals: {
    totalTicketSales: number;
    totalFuelExpense: number;
    totalNetBalance: number;
    totalTicketsCount: number;
    totalSeatsSold: number;
    totalFuelLiters: number;
    fuelToSalesRatio: number;
  };
}

export interface FuelEntry {
  id: string;
  companyId?: string;
  reconciliationId?: string;
  vehicleId?: string;
  serialNo?: string;
  date: string;
  dayOfWeek: string;
  time: string;
  vehicleRegNo: string;
  direction: string;
  route: string;
  supervisor: string;
  driver: string;
  totalKm: number;
  mileage: number;
  expectedFuelLiters: number;
  actualFuelLiters: number;
  fuelRatePerLiter: number;
  totalCost: number;
  expectedFuelCost?: number;
  fuelCostDifference?: number;
  fuelDifference: number;
  notes?: string;
  createdAt: string;
}

export interface FuelSettings {
  commonMileage: number;
  fuelPricePerLiter: number;
}

export interface TripChartRow {
  id: string;
  serialNo: number;
  departureTime: string; // e.g. "04:30 AM"
  routeId: string;
}

export interface TripChartSection {
  id: string;
  title: string;
  contactPhone?: string;
  defaultRouteId?: string;
  sortOrder: number;
  rows: TripChartRow[];
}

export interface TripChartTemplate {
  companyId: string;
  updatedAt: string;
  updatedBy?: string;
  sections: TripChartSection[];
}

export interface SavedTripChartDraft {
  vehicleId: string;
  driver: string;
  supervisor: string;
  scheduleId?: string;
}

export interface SavedTripChart {
  id: string;
  companyId: string;
  date: string; // YYYY-MM-DD
  title?: string;
  sections: TripChartSection[];
  drafts: Record<string, SavedTripChartDraft>;
  createdCount?: number;
  filledCount?: number;
  updatedAt: string;
  updatedBy?: string;
}

export interface TripChartDateSummary {
  date: string;
  title?: string;
  hasSavedChart: boolean;
  savedChartId?: string;
  totalSlots: number;
  filledCount: number;
  createdCount: number;
  upSchedulesCount: number;
  updatedAt?: string;
  updatedBy?: string;
}

export interface BulkChartTripEntry {
  rowId?: string;
  sectionId?: string;
  sectionTitle?: string;
  serialNo?: number;
  departureTime: string;
  routeId: string;
  vehicleId: string;
  driver?: string;
  supervisor: string;
}

export interface BulkChartTripResponse {
  success: boolean;
  createdSchedules: Schedule[];
  createdRowLinks?: Record<string, string>;
  createdCount: number;
  skippedDuplicates: Array<{
    serialNo?: number;
    sectionTitle?: string;
    departureTime: string;
    vehicleRegNo: string;
    reason: string;
  }>;
  errors: Array<{
    serialNo?: number;
    sectionTitle?: string;
    error: string;
  }>;
}

export interface TripCustomExpenseItem {
  id: string;
  title: string;
  amount: number;
  isLocked?: boolean;
}

export interface WaybillCustomEntry {
  id: string;
  side: WaybillSide;
  title: string;
  amount: number;
  isLocked?: boolean;
  presetId?: string;
}

export type WaybillFinalDirection = 'OFFICE_PAY' | 'SUPERVISOR_DEPOSIT' | 'SETTLED';

export interface WaybillSettlementSummary {
  upCollection: number;
  upTripExpense: number;
  fuelPaidExpense: number;
  upNetResult: number;
  downCollection: number;
  downTripExpense: number;
  vehicleRentTotal: number;
  downNetResult: number;
  autoUpCredit: number;
  autoUpDebit: number;
  autoDownCredit: number;
  autoDownDebit: number;
  autoVehicleRentCredit: number;
  extraCreditTotal: number;
  extraDebitTotal: number;
  finalCreditTotal: number;
  finalDebitTotal: number;
  finalNetAmount: number;
  finalDirection: WaybillFinalDirection;
}

export type TripExpenseSplitValues = Record<string, number>;

export interface TripExpenseRecord {
  id: string;
  companyId: string;
  operationalDate: string; // YYYY-MM-DD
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
  upTotalExpense?: number;
  downTotalExpense?: number;
  lockedUpKeys?: string[];
  lockedDownKeys?: string[];
  officeCreditItems?: WaybillCustomEntry[];
  officeDebitItems?: WaybillCustomEntry[];
  waybillSummary?: WaybillSettlementSummary;
  tollExpense: number;
  driverAllowance: number;
  supervisorAllowance: number;
  helperAllowance: number;
  maintenanceExpense: number;
  customExpenses: TripCustomExpenseItem[];
  totalOperationalExpense: number;
  notes?: string;
  updatedBy?: string;
  updatedAt: string;
}

export interface CompleteTripCounterBreakdown {
  counterId: string;
  counterName: string;
  counterCode: string;
  counterColor: string;
  direction: 'UP' | 'DOWN';
  ticketCount: number;
  seatsCount: number;
  grossSeatFare: number;
  commissionAmount: number;
  netSeatFare: number;
  cargoFare: number;
  netTotalFare: number;
}

export interface CompleteTripDetailResponse {
  success?: boolean;
  operationalDate: string;
  vehicleId?: string;
  vehicleRegNo: string;
  upTrip?: Schedule;
  downTrip?: Schedule;
  upBookings: Booking[];
  downBookings: Booking[];
  fuelEntries: FuelEntry[];
  reconciliation?: Reconciliation;
  expense?: TripExpenseRecord;
  counterBreakdown: CompleteTripCounterBreakdown[];
}

export type AdminNoteCategory = 'general' | 'urgent' | 'vehicle' | 'staff' | 'finance';

export interface AdminNote {
  id: string;
  companyId: string;
  title: string;
  content: string;
  category: AdminNoteCategory;
  isPinned: boolean;
  isLocked?: boolean;
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export type AdminTodoPriority = 'high' | 'medium' | 'low';

export interface AdminTodo {
  id: string;
  companyId: string;
  title: string;
  notes?: string;
  priority: AdminTodoPriority;
  dueDate?: string;
  isPinned?: boolean;
  isCompleted: boolean;
  completedAt?: string;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

// ==========================================
// Route & Bus Time Management + Real-Time Group Messaging
// ==========================================

export type RouteTimeStatus = 'on_time' | 'delayed' | 'cancelled';

export interface RouteStoppageTime {
  id: string;
  stopName: string;
  orderIndex: number;
  offsetMinutes: number;
  haltMinutes: number;
  notes?: string;
}

export interface RouteTimeSchedule {
  id: string;
  companyId: string;
  routeId: string;
  routeName: string;
  direction: TripDirection;
  departureTime: string;
  coachLabel?: string;
  vehicleRegNo?: string;
  totalDurationMinutes: number;
  delayMinutes: number;
  status: RouteTimeStatus;
  delayReason?: string;
  stoppages: RouteStoppageTime[];
  isActive: boolean;
  updatedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export type CounterDepartureStatus = 'pending' | 'departed' | 'delayed';

export interface CounterDepartureLog {
  id: string;
  companyId: string;
  date: string; // YYYY-MM-DD
  scheduleId: string;
  tripNo: string;
  vehicleRegNo: string;
  routeId: string;
  routeName: string;
  direction: TripDirection;
  counterId: string;
  counterName: string;
  counterCode: string;
  scheduledDepartureTime: string;
  estimatedMinutesFromOrigin: number;
  estimatedCounterTime: string;
  actualDepartureTime: string;
  actualDepartureIso: string;
  delayMinutes: number;
  status: CounterDepartureStatus;
  note?: string;
  recordedById: string;
  recordedByName: string;
  recordedByRole: UserRole;
  updatedAt: string;
}

export interface CounterBookingTimingStat {
  counterId: string;
  preDepartureTickets: number;
  preDepartureSeats: number;
  postDepartureTickets: number;
  postDepartureSeats: number;
  referenceSource: 'actual_now_time' | 'estimated_eta';
  referenceTimeText: string;
}

export type TeamMessagePriority = 'normal' | 'urgent';

export type TeamMessageAttachmentKind = 'image' | 'pdf' | 'trip_chart_image';

export interface TeamMessageAttachment {
  id: string;
  fileName: string;
  mimeType: 'image/jpeg' | 'image/png' | 'application/pdf';
  sizeBytes: number;
  kind: TeamMessageAttachmentKind;
  url: string;
  chartDate?: string;
}

export interface TeamMessage {
  id: string;
  companyId: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  senderRoleLabel?: string;
  text: string;
  priority: TeamMessagePriority;
  isPinned?: boolean;
  routeId?: string;
  routeName?: string;
  tripTime?: string;
  attachment?: TeamMessageAttachment;
  createdAt: string;
  updatedAt?: string;
}

export interface RealtimePresenceUser {
  userId: string;
  name: string;
  role: UserRole;
  roleLabel: string;
  connectedAt: string;
}

export type RealtimeEvent =
  | { type: 'presence:update'; companyId: string; onlineUsers: RealtimePresenceUser[] }
  | { type: 'chat:message:created'; companyId: string; message: TeamMessage }
  | { type: 'chat:message:updated'; companyId: string; message: TeamMessage }
  | { type: 'chat:message:deleted'; companyId: string; messageId: string }
  | {
      type: 'chat:messages:pruned';
      companyId: string;
      cutoffDate: string;
      deletedCount: number;
    }
  | {
      type: 'time:schedule:updated';
      companyId: string;
      action: 'created' | 'updated' | 'deleted' | 'seeded';
      scheduleId?: string;
    }
  | {
      type: 'departure:log:updated';
      companyId: string;
      date: string;
      scheduleId: string;
      counterId: string;
      log?: CounterDepartureLog;
    };

export type DemoTrialMode = '3_days' | '1_hour' | 'unlimited';

export type DemoLoginSlot =
  | 'admin'
  | 'up_counter'
  | 'down_counter'
  | 'operating_1'
  | 'operating_2'
  | 'fuel_manager';

export interface DemoButtonInfo {
  slot: DemoLoginSlot;
  group: 'admin' | 'employee';
  label: string;
  subtitle: string;
  loginId: string;
  roleLabel: string;
  available: boolean;
}

export interface DemoPortalConfig {
  enabled: boolean;
  demoSlug: string;
  externalUrl: string;
  buttonLabel: string;
  trialDurationMode: DemoTrialMode;
  ownerName: string;
  ownerPhone: string;
  whatsappNumber: string;
  subscriptionOfferNote: string;
  customAdminGuideNote: string;
  customEmployeeGuideNote: string;
  updatedAt?: string;
}

export type SubscriptionInquiryStatus = 'new' | 'contacted' | 'confirmed';

export interface SubscriptionInquiry {
  id: string;
  visitorName: string;
  companyName: string;
  phone: string;
  whatsapp?: string;
  preferredPlan: string;
  message: string;
  sourceSlug?: string;
  status: SubscriptionInquiryStatus;
  createdAt: string;
  updatedAt?: string;
}

