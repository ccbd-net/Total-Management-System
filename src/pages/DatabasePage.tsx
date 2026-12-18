import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
import { api } from '../services/api.ts';
import type {
  Schedule,
  Vehicle,
  RouteItem,
  FuelEntry,
  FuelSettings,
  Reconciliation,
  TripExpenseRecord,
} from '../types/index.ts';
import {
  formatTaka,
  toBengaliDigits,
  getTodayDhakaDate,
  formatBengaliDate,
  formatTime12Hour,
} from '../utils/formatters.ts';
import { combineRouteNames, downloadElementAsPDF, printElementById } from '../utils/pdfGenerator.ts';
import {
  formatSignedFuelCostDiff,
  normalizeRegNo,
  type OwnerReportSummaryItem,
} from '../utils/whatsapp.ts';
import { OwnerWhatsAppModal } from '../components/OwnerWhatsAppModal.tsx';
import { CompleteTripModal, type CompleteTripModalTarget } from '../components/CompleteTripModal.tsx';
import { DateInput } from '../components/DateInput.tsx';
import { useDataSync } from '../hooks/useDataSync.ts';
import { getEffectiveSeatCapacity } from '../utils/seatPlan.ts';
import {
  computeTripExpenseTotal,
  evaluateTripCompleteness,
  findMatchingTripExpense,
} from '../utils/tripCompleteness.ts';
import { sortVehiclesAscending } from '../utils/sortUtils.ts';
import { extractRouteNumber } from '../utils/routeSort.ts';
import { resolveCompanyPrintLogoUrl } from '../utils/brandAssets.ts';
import {
  Database,
  Calendar,
  Clock,
  Bus,
  User,
  Search,
  Printer,
  Download,
  FileSpreadsheet,
  RefreshCw,
  Sparkles,
  CheckCircle2,
  Moon,
  Info,
  Route as RouteIcon,
  TrendingUp,
  Award,
  MessageCircle,
  Receipt,
  Eye,
  X,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';

export interface DatabaseRow {
  id: string;
  autoSerial: number;
  dateDisplay: string;
  operationalDate: string; // The date when the trip is counted
  isNightHold: boolean;
  vehicleRegNo: string;
  seatCapacityLabel: string;
  vehicleOwnerName?: string;
  vehicleOwnerPhone?: string;
  upTime: string;
  upTripNo?: string;
  downTime: string;
  downTripNo?: string;
  timeDiffDisplay: string;
  timeDiffMinutes: number;
  routeMerged: string;
  distanceKmDisplay: string;
  totalDistanceKm: number;
  fuelTotalKm: number;
  upSeatsAndFare: string;
  upBookedSeats: number;
  upSeatFare: number;
  upCargoFare: number;
  upFare: number;
  downSeatsAndFare: string;
  downBookedSeats: number;
  downSeatFare: number;
  downCargoFare: number;
  downFare: number;
  totalSeatsAndFare: string;
  combinedSeats: number;
  combinedSeatFare: number;
  combinedCargoFare: number;
  combinedFare: number;
  upVehicleRent: number;
  downVehicleRent: number;
  totalVehicleRent: number;
  fuelExpectedLiters: number;
  fuelActualLiters: number;
  fuelLiterDiff: number | null;
  fuelExpectedCost: number;
  fuelActualCost: number;
  fuelCostDiff: number | null;
  upCheckerCounter: number | null;
  upCheckerRoad: number | null;
  downCheckerCounter: number | null;
  downCheckerRoad: number | null;
  supervisorDisplay: string;
  driverDisplay: string;
  isFullTrip: boolean; // True when UP + DOWN paired and completed
  status: string;
  vehicleId?: string;
  upTripId?: string;
  downTripId?: string;
  reconciliationId?: string;
  expense?: TripExpenseRecord;
  operationalExpense: number;
  officeRentDeposit: number;
  officeExtraCredit: number;
  totalOfficeCredit: number;
  officeExtraDebit: number;
  officeAccountResult: number;
  totalExpense: number;
  netBalance: number;
  completenessPercent: number;
  isComplete100: boolean;
}

// Convert "07:30 AM" or "04:00 PM" into minutes from 00:00
function timeToMinutes(timeStr: string): number {
  if (!timeStr) return 0;
  const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) return 0;
  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  const period = match[3].toUpperCase();

  if (period === 'PM' && hours < 12) hours += 12;
  if (period === 'AM' && hours === 12) hours = 0;

  return hours * 60 + minutes;
}

// Calculate time difference between UP time and DOWN time
function calculateTimeDifference(upTime: string, downTime: string, isNightHold: boolean): { display: string; minutes: number } {
  if (!upTime || !downTime || downTime.includes('অপেক্ষমাণ') || downTime.includes('আগামীকাল')) {
    return { display: 'নির্ধারিত হয়নি', minutes: 0 };
  }

  const upMin = timeToMinutes(upTime);
  let downMin = timeToMinutes(downTime);

  let diffMinutes = 0;
  if (isNightHold) {
    // Night hold: Down trip is next day
    diffMinutes = (1440 + downMin) - upMin;
  } else {
    // Same day trip
    if (downMin >= upMin) {
      diffMinutes = downMin - upMin;
    } else {
      // Overnight or return later
      diffMinutes = (1440 + downMin) - upMin;
    }
  }

  if (diffMinutes < 0) diffMinutes = 0;

  const hours = Math.floor(diffMinutes / 60);
  const mins = diffMinutes % 60;

  const display = `${toBengaliDigits(hours)} ঘণ্টা ${mins > 0 ? `${toBengaliDigits(mins)} মিনিট` : '০০ মিনিট'}`;
  return { display, minutes: diffMinutes };
}

// Clean up parenthesis details like (ভায়া পদ্মা সেতু)
function cleanRouteName(str: string): string {
  if (!str) return '';
  return str.replace(/\([^)]*\)/g, '').trim();
}

// Compact Route Merging using Reconciliation's combineRouteNames helper (saves space on print/PDF)
function mergeRoutes(upRouteName: string, downRouteName: string): string {
  if (!upRouteName && !downRouteName) return 'সমন্বয় অপেক্ষমাণ';
  const upClean = cleanRouteName(upRouteName);
  const downClean = cleanRouteName(downRouteName);
  if (!upClean) return `${downClean} (ডাউন)`;
  if (!downClean) return `${upClean} (আপ - ফিরতি বাকি)`;
  return combineRouteNames(upClean, downClean);
}

// Calculate yesterday's date
function getYesterdayDate(dateStr: string): string {
  const d = new Date(dateStr);
  d.setDate(d.getDate() - 1);
  return d.toISOString().split('T')[0];
}

// Calculate tomorrow's date
function getTomorrowDate(dateStr: string): string {
  const d = new Date(dateStr);
  d.setDate(d.getDate() + 1);
  return d.toISOString().split('T')[0];
}

// Helper to determine route distance in KM
function getRouteDistance(routes: RouteItem[], routeId?: string, routeName?: string): number {
  if (routeId) {
    const found = routes.find((r) => r.id === routeId);
    if (found?.distanceKm && found.distanceKm > 0) return found.distanceKm;
  }
  if (routeName) {
    const found = routes.find((r) => r.name.toLowerCase() === routeName.toLowerCase());
    if (found?.distanceKm && found.distanceKm > 0) return found.distanceKm;
    const name = routeName.toLowerCase();
    if (name.includes('কালকিনি') || name.includes('সাহেবরামপুর')) return 125;
    if (name.includes('মাদারীপুর') && (name.includes('ঢাকা') || name.includes('গুলিস্তান') || name.includes('সায়দাবাদ') || name.includes('কদমতলী'))) return 110;
    if (name.includes('বরিশাল')) return 180;
  }
  return 110; // Default realistic distance in KM
}

function getScheduleFareBreakdown(s?: Schedule): { seat: number; cargo: number; total: number } {
  if (!s) return { seat: 0, cargo: 0, total: 0 };
  const cargo = Math.max(0, Number(s.totalCargoCollection) || 0);
  const total = Math.max(0, Number(s.totalCollection) || 0);
  const seat =
    s.totalSeatCollection !== undefined && s.totalSeatCollection !== null
      ? Math.max(0, Number(s.totalSeatCollection) || 0)
      : Math.max(0, total - cargo);
  return { seat, cargo, total: seat + cargo };
}

function formatSignedFuelLitersDiff(diff?: number | null): string {
  if (diff === null || diff === undefined || Number.isNaN(diff)) return '-';
  const rounded = Math.round(diff * 10) / 10;
  if (rounded > 0) return `+${toBengaliDigits(rounded.toFixed(1))} লিঃ`;
  if (rounded < 0) return `-${toBengaliDigits(Math.abs(rounded).toFixed(1))} লিঃ`;
  return `০ লিঃ`;
}

function getFuelDiffTone(literDiff: number | null, costDiff: number | null): 'MORE' | 'EQUAL' | 'LESS' | 'NONE' {
  if (literDiff === null && costDiff === null) return 'NONE';
  const roundedL = literDiff !== null ? Math.round(literDiff * 10) / 10 : 0;
  const roundedC = costDiff !== null ? Math.round(costDiff) : 0;
  if (roundedL > 0 || roundedC > 0) return 'MORE';
  if (roundedL < 0 || roundedC < 0) return 'LESS';
  return 'EQUAL';
}

function extractOfficeAccountBreakdown(expense?: TripExpenseRecord) {
  const creditItems = Array.isArray(expense?.officeCreditItems) ? expense!.officeCreditItems : [];
  const debitItems = Array.isArray(expense?.officeDebitItems) ? expense!.officeDebitItems : [];

  let officeRentDeposit = 0;
  let officeExtraCredit = 0;

  for (const item of creditItems) {
    const amt = Math.max(0, Number(item?.amount) || 0);
    if (amt <= 0) continue;
    const isRent =
      item?.presetId === 'manual-vehicle-rent' ||
      String(item?.title || '').includes('গাড়ি ভাড়া');
    if (isRent) {
      officeRentDeposit += amt;
    } else {
      officeExtraCredit += amt;
    }
  }

  const officeExtraDebit = debitItems.reduce(
    (sum, item) => sum + Math.max(0, Number(item?.amount) || 0),
    0
  );

  officeRentDeposit = Math.round(officeRentDeposit * 100) / 100;
  officeExtraCredit = Math.round(officeExtraCredit * 100) / 100;
  const totalOfficeCredit = Math.round((officeRentDeposit + officeExtraCredit) * 100) / 100;
  const roundedDebit = Math.round(officeExtraDebit * 100) / 100;
  const officeAccountResult = Math.round((totalOfficeCredit - roundedDebit) * 100) / 100;

  return {
    officeRentDeposit,
    officeExtraCredit,
    totalOfficeCredit,
    officeExtraDebit: roundedDebit,
    officeAccountResult,
  };
}

function formatSignedTaka(amount: number): string {
  const rounded = Math.round(amount * 100) / 100;
  if (rounded > 0) return `+${formatTaka(rounded)}`;
  if (rounded < 0) return `-${formatTaka(Math.abs(rounded))}`;
  return formatTaka(0);
}

export const DatabasePage: React.FC = () => {
  const { user, isCompanyAdmin, isMasterAdmin, isModerator, isAdvisor, isDriver } = useAuth();
  const canEditExpenses = Boolean(!isAdvisor && !isDriver && (isMasterAdmin || isModerator || isCompanyAdmin));
  const [date, setDate] = useState<string>(getTodayDhakaDate());
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [routes, setRoutes] = useState<RouteItem[]>([]);
  const [fuelEntries, setFuelEntries] = useState<FuelEntry[]>([]);
  const [reconciliations, setReconciliations] = useState<Reconciliation[]>([]);
  const [tripExpenses, setTripExpenses] = useState<TripExpenseRecord[]>([]);
  const [fuelSettings, setFuelSettings] = useState<FuelSettings>({ commonMileage: 4, fuelPricePerLiter: 135.4 });
  const [printPaperSize, setPrintPaperSize] = useState<'legal-landscape' | 'A4-landscape'>('legal-landscape');
  const [loading, setLoading] = useState<boolean>(true);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [vehicleFilter, setVehicleFilter] = useState<string>('ALL');
  const [tripTypeFilter, setTripTypeFilter] = useState<
    'ALL' | 'COMPLETE_100' | 'EXPENSE_PENDING' | 'FULL_TRIPS' | 'NIGHT_HOLD' | 'PENDING'
  >('ALL');
  const [showWhatsAppModal, setShowWhatsAppModal] = useState<boolean>(false);
  const [selectedTripTarget, setSelectedTripTarget] = useState<CompleteTripModalTarget | null>(null);
  const [expandedDbRoutes, setExpandedDbRoutes] = useState<Record<string, boolean>>({});

  // AI Insights State
  const [aiReport, setAiReport] = useState<string>('');
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [showAiModal, setShowAiModal] = useState<boolean>(false);

  // Load schedules, vehicles, routes, reconciliations, fuel entries, and trip expenses
  const fetchData = async () => {
    setLoading(true);
    try {
      const yesterday = getYesterdayDate(date);
      const [schRes, vehRes, routeRes, fuelRes, fuelSettRes, reconRes, expRes] = await Promise.all([
        api.getSchedules({ date }),
        api.getVehicles(),
        api.getRoutes(),
        api.getFuelEntries({ startDate: yesterday, endDate: date }).catch(() => ({ entries: [] })),
        isDriver
          ? Promise.resolve({ settings: { commonMileage: 4, fuelPricePerLiter: 0 } })
          : api.getFuelSettings().catch(() => ({ settings: { commonMileage: 4, fuelPricePerLiter: 135.4 } })),
        api.getReconciliations(date).catch(() => ({ reconciliations: [] })),
        isDriver
          ? Promise.resolve({ expenses: [] as TripExpenseRecord[] })
          : api.getTripExpenses({ date }).catch(() => ({ expenses: [] as TripExpenseRecord[] })),
      ]);
      setSchedules(schRes.schedules || []);
      setVehicles(sortVehiclesAscending(vehRes.vehicles || []));
      setRoutes(routeRes.routes || []);
      setFuelEntries(fuelRes.entries || []);
      setReconciliations(reconRes.reconciliations || []);
      setTripExpenses(isDriver ? [] : expRes.expenses || []);
      if (fuelSettRes?.settings) {
        setFuelSettings(
          isDriver ? { ...fuelSettRes.settings, fuelPricePerLiter: 0 } : fuelSettRes.settings
        );
      }
    } catch (err) {
      console.error('Failed to load database records:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [date]);

  useDataSync(
    React.useCallback(() => {
      fetchData();
    }, [date])
  );

  // Construct Data Table rows implementing the exact Night Hold logic:
  // - If an UP trip (e.g. 1-11-26) has isNightHold: true, its round trip completes on return day (2-11-26).
  // - Therefore, on 2-11-26, it is counted as a completed full round trip!
  // - On 1-11-26, it is marked as awaiting return next day and does NOT count as a completed full trip.
  // - Exactly 13 specified columns:
  //   তারিখ - গাড়ি নাম্বার - নাইট হোল্ড - আপ ট্রিপ সময় - ডাউন ট্রিপ সময় - সময় ব্যবধান (আপ সময় - ডাউন সময়) -
  //   রুট (আপ ট্রিপ রুট + ডাউন ট্রিপ রুট) - মোট দুরত্ব (আপ রুট কিমি + ডাউন ট্রিপ কিমি) -
  //   আপ ট্রিপ সিট বুকিং সংখ্যা + মোট ভাড়া - ডাউন ট্রিপ সিট বুকিং সংখ্যা + মোট ভাড়া -
  //   মোট সিট বুকিং ও মোট ভাড়ার টাকা - সুপারভাইজার - ড্রাইভার
  const tableRows: DatabaseRow[] = useMemo(() => {
    const rows: DatabaseRow[] = [];
    const yesterday = getYesterdayDate(date);
    const tomorrow = getTomorrowDate(date);

    const vehicleByReg = new Map<string, Vehicle>();
    vehicles.forEach((v) => {
      vehicleByReg.set(normalizeRegNo(v.regNo), v);
    });

    const routeRentMap = new Map<string, number>();
    routes.forEach((r) => {
      routeRentMap.set(r.id, Number(r.baseFare) || 0);
    });

    const getFuelForVehicleOnDate = (vehReg: string, targetDate: string, reconId?: string) => {
      const normReg = normalizeRegNo(vehReg);
      const matched = fuelEntries.filter(
        (f) =>
          (reconId && f.reconciliationId === reconId) ||
          (normalizeRegNo(f.vehicleRegNo) === normReg && f.date === targetDate)
      );
      if (matched.length === 0) {
        return {
          fuelTotalKm: 0,
          expectedLiters: 0,
          actualLiters: 0,
          literDiff: null as number | null,
          expectedCost: 0,
          actualCost: 0,
          costDiff: null as number | null,
        };
      }
      let fuelTotalKm = 0;
      let expectedLiters = 0;
      let actualLiters = 0;
      let expectedCost = 0;
      let actualCost = 0;
      matched.forEach((f) => {
        const rate = Number(f.fuelRatePerLiter) || fuelSettings.fuelPricePerLiter || 135.4;
        const expL = Number(f.expectedFuelLiters) || 0;
        const actL = Number(f.actualFuelLiters) || 0;
        const expC =
          f.expectedFuelCost !== undefined && f.expectedFuelCost !== null
            ? Math.round(Number(f.expectedFuelCost))
            : Math.round(expL * rate);
        const actC = Number(f.totalCost) || Math.round(actL * rate);
        fuelTotalKm += Number(f.totalKm) || 0;
        expectedLiters += expL;
        actualLiters += actL;
        expectedCost += expC;
        actualCost += actC;
      });
      return {
        fuelTotalKm,
        expectedLiters: Math.round(expectedLiters * 10) / 10,
        actualLiters: Math.round(actualLiters * 10) / 10,
        literDiff: Number((actualLiters - expectedLiters).toFixed(2)),
        expectedCost,
        actualCost,
        costDiff: actualCost - expectedCost,
      };
    };

    const findRecon = (upTrip?: Schedule, downTrip?: Schedule): Reconciliation | undefined => {
      if (upTrip?.reconciliationId) {
        const byId = reconciliations.find((r) => r.id === upTrip.reconciliationId);
        if (byId) return byId;
      }
      if (downTrip?.reconciliationId) {
        const byId = reconciliations.find((r) => r.id === downTrip.reconciliationId);
        if (byId) return byId;
      }
      return reconciliations.find(
        (r) =>
          (upTrip && r.upTripId === upTrip.id) ||
          (downTrip && r.downTripId === downTrip.id)
      );
    };

    const extractCheckerPair = (trip?: Schedule): { counter: number | null; road: number | null } => {
      if (!trip) return { counter: null, road: null };
      if (
        trip.checkerCounterSeats === undefined &&
        trip.checkerRoadSeats === undefined
      ) {
        return { counter: null, road: null };
      }
      return {
        counter: Number(trip.checkerCounterSeats ?? 0),
        road: Number(trip.checkerRoadSeats ?? 0),
      };
    };

    // Group schedules by vehicle
    const vehicleGroups = new Map<string, {
      yesterdayNightHoldUp: Schedule[];
      todayUpRegular: Schedule[];
      todayUpNightHold: Schedule[];
      todayDown: Schedule[];
    }>();

    schedules.forEach((sch) => {
      const reg = sch.vehicleRegNo;
      if (!vehicleGroups.has(reg)) {
        vehicleGroups.set(reg, {
          yesterdayNightHoldUp: [],
          todayUpRegular: [],
          todayUpNightHold: [],
          todayDown: [],
        });
      }
      const group = vehicleGroups.get(reg)!;

      if (sch.direction === 'UP') {
        if (sch.isNightHold) {
          if (sch.date === yesterday || sch.date < date) {
            // Yesterday's night-hold UP trip returning on this operational date
            group.yesterdayNightHoldUp.push(sch);
          } else {
            // Initiated today, returns tomorrow
            group.todayUpNightHold.push(sch);
          }
        } else {
          group.todayUpRegular.push(sch);
        }
      } else {
        // DOWN trips for this date
        if (sch.date === date) {
          group.todayDown.push(sch);
        }
      }
    });

    let autoSl = 1;

    vehicleGroups.forEach((group, vehReg) => {
      // 1. Process yesterday's Night Hold UP trips that return today
      // Rule: Tripped counted on today (return day)
      group.yesterdayNightHoldUp.forEach((upTrip) => {
        const downTrip = group.todayDown.shift();
        const isNightHold = true;
        const isFullTrip = Boolean(downTrip);

        const dateDisplay = downTrip
          ? `${formatBengaliDate(yesterday)} (আপ) + ${formatBengaliDate(date)} (ডাউন)`
          : `${formatBengaliDate(yesterday)} (আপ) [আজ ${formatBengaliDate(date)} ডাউন অপেক্ষমাণ]`;

        const upTime = `${formatTime12Hour(upTrip.departureTime)} ${upTrip.tripSequenceLabel ? `(${upTrip.tripSequenceLabel})` : ''}`;
        const downTime = downTrip ? `${formatTime12Hour(downTrip.departureTime)}` : 'ডাউন ট্রিপ অপেক্ষমাণ';

        const { display: timeDiffDisplay, minutes: timeDiffMinutes } =
          downTrip
            ? calculateTimeDifference(upTrip.departureTime, downTrip.departureTime, isNightHold)
            : { display: 'নির্ধারিত হয়নি', minutes: 0 };

        const upRoute = upTrip.routeName || '';
        const downRoute = downTrip?.routeName || '';
        const routeMerged = mergeRoutes(upRoute, downRoute);

        // Distance in KM
        const upKm = getRouteDistance(routes, upTrip.routeId, upTrip.routeName);
        const downKm = downTrip ? getRouteDistance(routes, downTrip.routeId, downTrip.routeName) : 0;
        const totalDistanceKm = upKm + downKm;
        const distanceKmDisplay = downTrip
          ? `${toBengaliDigits(upKm)} কিমি + ${toBengaliDigits(downKm)} কিমি = ${toBengaliDigits(totalDistanceKm)} কিমি`
          : `${toBengaliDigits(upKm)} কিমি`;

        // Seats & Fares (Seat + Cargo = Total)
        const upBookedSeats = upTrip.totalBookedSeats || 0;
        const upFares = getScheduleFareBreakdown(upTrip);
        const downBookedSeats = downTrip?.totalBookedSeats || 0;
        const downFares = getScheduleFareBreakdown(downTrip);
        const combinedSeats = upBookedSeats + downBookedSeats;
        const combinedSeatFare = upFares.seat + downFares.seat;
        const combinedCargoFare = upFares.cargo + downFares.cargo;
        const combinedFare = combinedSeatFare + combinedCargoFare;

        const upSeatsAndFare = `${toBengaliDigits(upBookedSeats)} সিট | ${formatTaka(upFares.total)}`;
        const downSeatsAndFare = downTrip
          ? `${toBengaliDigits(downBookedSeats)} সিট | ${formatTaka(downFares.total)}`
          : '-';
        const totalSeatsAndFare = `${toBengaliDigits(combinedSeats)} সিট | ${formatTaka(combinedFare)}`;

        // Supervisor
        const upSup = upTrip.supervisor || '';
        const downSup = downTrip?.supervisor || '';
        let supervisorDisplay = '';
        if (downTrip && upSup && downSup) {
          supervisorDisplay = upSup === downSup ? upSup : `আপ: ${upSup} | ডাউন: ${downSup}`;
        } else {
          supervisorDisplay = upSup || downSup || '-';
        }

        // Driver
        const upDrv = upTrip.driver || '';
        const downDrv = downTrip?.driver || '';
        let driverDisplay = '';
        if (downTrip && upDrv && downDrv) {
          driverDisplay = upDrv === downDrv ? upDrv : `আপ: ${upDrv} | ডাউন: ${downDrv}`;
        } else {
          driverDisplay = upDrv || downDrv || '-';
        }

        const matchedRecon = findRecon(upTrip, downTrip);
        const matchedVeh = vehicleByReg.get(normalizeRegNo(vehReg));
        const seatCap = matchedVeh?.seatCapacity || upTrip.seatCapacity || downTrip?.seatCapacity || 42;
        const hasEC = Boolean(matchedVeh?.hasEngineCoverSeats ?? upTrip.hasEngineCoverSeats ?? downTrip?.hasEngineCoverSeats);
        const effSeats = getEffectiveSeatCapacity(seatCap, hasEC);
        const seatCapacityLabel = `${toBengaliDigits(effSeats)} আসন${hasEC ? ' (ইঞ্জিনসহ)' : ''}`;
        const upVehicleRent = Number(upTrip.vehicleRent ?? routeRentMap.get(upTrip.routeId) ?? 0);
        const downVehicleRent = downTrip ? Number(downTrip.vehicleRent ?? routeRentMap.get(downTrip.routeId) ?? 0) : 0;
        const totalVehicleRent = upVehicleRent + downVehicleRent;
        const owner = upTrip.vehicleOwnerName || downTrip?.vehicleOwnerName || matchedVeh?.ownerName || 'সাধারণ';
        const fuelInfo = getFuelForVehicleOnDate(vehReg, date, matchedRecon?.id);
        const upChk = extractCheckerPair(upTrip);
        const downChk = extractCheckerPair(downTrip);
        const matchedExpense = findMatchingTripExpense(tripExpenses, {
          operationalDate: date,
          vehicleRegNo: vehReg,
          vehicleId: matchedVeh?.id || upTrip.vehicleId,
          upTripId: upTrip.id,
          downTripId: downTrip?.id,
          reconciliationId: matchedRecon?.id,
        });
        const operationalExpense = computeTripExpenseTotal(matchedExpense);
        const officeInfo = extractOfficeAccountBreakdown(matchedExpense);
        const totalExpense = Math.round((fuelInfo.actualCost + totalVehicleRent + operationalExpense) * 100) / 100;
        const netBalance = Math.round(((combinedFare - totalExpense) + officeInfo.officeAccountResult) * 100) / 100;
        const completeness = evaluateTripCompleteness({
          upTrip,
          downTrip,
          hasFuelData: fuelInfo.literDiff !== null || fuelInfo.actualCost > 0,
          expense: matchedExpense,
          reconciliation: matchedRecon,
        });

        rows.push({
          id: `row-nh-${autoSl}-${vehReg}`,
          autoSerial: autoSl++,
          dateDisplay,
          operationalDate: date,
          isNightHold: true,
          vehicleRegNo: vehReg,
          seatCapacityLabel,
          vehicleOwnerName: owner,
          vehicleOwnerPhone: matchedVeh?.ownerPhone,
          upTime,
          upTripNo: upTrip.tripNo,
          downTime,
          downTripNo: downTrip?.tripNo,
          timeDiffDisplay,
          timeDiffMinutes,
          routeMerged: matchedRecon?.routeName && !matchedRecon.routeName.includes('=')
            ? cleanRouteName(matchedRecon.routeName)
            : routeMerged,
          distanceKmDisplay,
          totalDistanceKm,
          fuelTotalKm: fuelInfo.fuelTotalKm,
          upSeatsAndFare,
          upBookedSeats,
          upSeatFare: upFares.seat,
          upCargoFare: upFares.cargo,
          upFare: upFares.total,
          downSeatsAndFare,
          downBookedSeats,
          downSeatFare: downFares.seat,
          downCargoFare: downFares.cargo,
          downFare: downFares.total,
          totalSeatsAndFare,
          combinedSeats,
          combinedSeatFare,
          combinedCargoFare,
          combinedFare,
          upVehicleRent,
          downVehicleRent,
          totalVehicleRent,
          fuelExpectedLiters: fuelInfo.expectedLiters,
          fuelActualLiters: fuelInfo.actualLiters,
          fuelLiterDiff: fuelInfo.literDiff,
          fuelExpectedCost: fuelInfo.expectedCost,
          fuelActualCost: fuelInfo.actualCost,
          fuelCostDiff: fuelInfo.costDiff,
          upCheckerCounter: upChk.counter,
          upCheckerRoad: upChk.road,
          downCheckerCounter: downChk.counter,
          downCheckerRoad: downChk.road,
          supervisorDisplay,
          driverDisplay,
          isFullTrip,
          status: isFullTrip ? 'সমন্বিত (নাইট হোল্ড পূর্ণাঙ্গ ট্রিপ)' : 'ডাউন ট্রিপ অপেক্ষমাণ',
          vehicleId: matchedVeh?.id || upTrip.vehicleId,
          upTripId: upTrip.id,
          downTripId: downTrip?.id,
          reconciliationId: matchedRecon?.id,
          expense: matchedExpense,
          operationalExpense,
          officeRentDeposit: officeInfo.officeRentDeposit,
          officeExtraCredit: officeInfo.officeExtraCredit,
          totalOfficeCredit: officeInfo.totalOfficeCredit,
          officeExtraDebit: officeInfo.officeExtraDebit,
          officeAccountResult: officeInfo.officeAccountResult,
          totalExpense,
          netBalance,
          completenessPercent: completeness.percent,
          isComplete100: completeness.isComplete,
        });
      });

      // 2. Process Regular same-day UP trips paired with remaining today DOWN trips
      const regularPairsCount = Math.max(group.todayUpRegular.length, group.todayDown.length);
      for (let i = 0; i < regularPairsCount; i++) {
        const upTrip = group.todayUpRegular[i];
        const downTrip = group.todayDown[i];
        const isFullTrip = Boolean(upTrip && downTrip);
        const isNightHold = false;

        const dateDisplay = formatBengaliDate(date);
        const upTime = upTrip
          ? `${formatTime12Hour(upTrip.departureTime)} ${upTrip.tripSequenceLabel ? `(${upTrip.tripSequenceLabel})` : ''}`
          : '-';
        const downTime = downTrip ? `${formatTime12Hour(downTrip.departureTime)}` : 'অপেক্ষমাণ';

        const { display: timeDiffDisplay, minutes: timeDiffMinutes } =
          upTrip && downTrip
            ? calculateTimeDifference(upTrip.departureTime, downTrip.departureTime, isNightHold)
            : { display: 'নির্ধারিত হয়নি', minutes: 0 };

        const upRoute = upTrip?.routeName || '';
        const downRoute = downTrip?.routeName || '';
        const routeMerged = mergeRoutes(upRoute, downRoute);

        // Distance in KM
        const upKm = upTrip ? getRouteDistance(routes, upTrip.routeId, upTrip.routeName) : 0;
        const downKm = downTrip ? getRouteDistance(routes, downTrip.routeId, downTrip.routeName) : 0;
        const totalDistanceKm = upKm + downKm;
        const distanceKmDisplay =
          upTrip && downTrip
            ? `${toBengaliDigits(upKm)}+${toBengaliDigits(downKm)} = ${toBengaliDigits(totalDistanceKm)} কিমি`
            : `${toBengaliDigits(upKm || downKm)} কিমি`;

        // Seats & Fares (Seat + Cargo = Total)
        const upBookedSeats = upTrip?.totalBookedSeats || 0;
        const upFares = getScheduleFareBreakdown(upTrip);
        const downBookedSeats = downTrip?.totalBookedSeats || 0;
        const downFares = getScheduleFareBreakdown(downTrip);
        const combinedSeats = upBookedSeats + downBookedSeats;
        const combinedSeatFare = upFares.seat + downFares.seat;
        const combinedCargoFare = upFares.cargo + downFares.cargo;
        const combinedFare = combinedSeatFare + combinedCargoFare;

        const upSeatsAndFare = upTrip ? `${toBengaliDigits(upBookedSeats)} সিট | ${formatTaka(upFares.total)}` : '-';
        const downSeatsAndFare = downTrip ? `${toBengaliDigits(downBookedSeats)} সিট | ${formatTaka(downFares.total)}` : '-';
        const totalSeatsAndFare = `${toBengaliDigits(combinedSeats)} সিট | ${formatTaka(combinedFare)}`;

        // Supervisor
        const upSup = upTrip?.supervisor || '';
        const downSup = downTrip?.supervisor || '';
        let supervisorDisplay = '';
        if (upTrip && downTrip && upSup && downSup) {
          supervisorDisplay = upSup === downSup ? upSup : `আপ: ${upSup} | ডাউন: ${downSup}`;
        } else {
          supervisorDisplay = upSup || downSup || '-';
        }

        // Driver
        const upDrv = upTrip?.driver || '';
        const downDrv = downTrip?.driver || '';
        let driverDisplay = '';
        if (upTrip && downTrip && upDrv && downDrv) {
          driverDisplay = upDrv === downDrv ? upDrv : `আপ: ${upDrv} | ডাউন: ${downDrv}`;
        } else {
          driverDisplay = upDrv || downDrv || '-';
        }

        const matchedRecon = findRecon(upTrip, downTrip);
        const matchedVeh = vehicleByReg.get(normalizeRegNo(vehReg));
        const seatCap = matchedVeh?.seatCapacity || upTrip?.seatCapacity || downTrip?.seatCapacity || 42;
        const hasEC = Boolean(matchedVeh?.hasEngineCoverSeats ?? upTrip?.hasEngineCoverSeats ?? downTrip?.hasEngineCoverSeats);
        const effSeats = getEffectiveSeatCapacity(seatCap, hasEC);
        const seatCapacityLabel = `${toBengaliDigits(effSeats)} আসন${hasEC ? ' (ইঞ্জিনসহ)' : ''}`;
        const upVehicleRent = upTrip ? Number(upTrip.vehicleRent ?? routeRentMap.get(upTrip.routeId) ?? 0) : 0;
        const downVehicleRent = downTrip ? Number(downTrip.vehicleRent ?? routeRentMap.get(downTrip.routeId) ?? 0) : 0;
        const totalVehicleRent = upVehicleRent + downVehicleRent;
        const owner = upTrip?.vehicleOwnerName || downTrip?.vehicleOwnerName || matchedVeh?.ownerName || 'সাধারণ';
        const fuelInfo = getFuelForVehicleOnDate(vehReg, date, matchedRecon?.id);
        const upChk = extractCheckerPair(upTrip);
        const downChk = extractCheckerPair(downTrip);
        const matchedExpense = findMatchingTripExpense(tripExpenses, {
          operationalDate: date,
          vehicleRegNo: vehReg,
          vehicleId: matchedVeh?.id || upTrip?.vehicleId || downTrip?.vehicleId,
          upTripId: upTrip?.id,
          downTripId: downTrip?.id,
          reconciliationId: matchedRecon?.id,
        });
        const operationalExpense = computeTripExpenseTotal(matchedExpense);
        const officeInfo = extractOfficeAccountBreakdown(matchedExpense);
        const totalExpense = Math.round((fuelInfo.actualCost + totalVehicleRent + operationalExpense) * 100) / 100;
        const netBalance = Math.round(((combinedFare - totalExpense) + officeInfo.officeAccountResult) * 100) / 100;
        const completeness = evaluateTripCompleteness({
          upTrip,
          downTrip,
          hasFuelData: fuelInfo.literDiff !== null || fuelInfo.actualCost > 0,
          expense: matchedExpense,
          reconciliation: matchedRecon,
        });

        rows.push({
          id: `row-reg-${autoSl}-${vehReg}-${i}`,
          autoSerial: autoSl++,
          dateDisplay,
          operationalDate: date,
          isNightHold: false,
          vehicleRegNo: vehReg,
          seatCapacityLabel,
          vehicleOwnerName: owner,
          vehicleOwnerPhone: matchedVeh?.ownerPhone,
          upTime,
          upTripNo: upTrip?.tripNo,
          downTime,
          downTripNo: downTrip?.tripNo,
          timeDiffDisplay,
          timeDiffMinutes,
          routeMerged: matchedRecon?.routeName && !matchedRecon.routeName.includes('=')
            ? cleanRouteName(matchedRecon.routeName)
            : routeMerged,
          distanceKmDisplay,
          totalDistanceKm,
          fuelTotalKm: fuelInfo.fuelTotalKm,
          upSeatsAndFare,
          upBookedSeats,
          upSeatFare: upFares.seat,
          upCargoFare: upFares.cargo,
          upFare: upFares.total,
          downSeatsAndFare,
          downBookedSeats,
          downSeatFare: downFares.seat,
          downCargoFare: downFares.cargo,
          downFare: downFares.total,
          totalSeatsAndFare,
          combinedSeats,
          combinedSeatFare,
          combinedCargoFare,
          combinedFare,
          upVehicleRent,
          downVehicleRent,
          totalVehicleRent,
          fuelExpectedLiters: fuelInfo.expectedLiters,
          fuelActualLiters: fuelInfo.actualLiters,
          fuelLiterDiff: fuelInfo.literDiff,
          fuelExpectedCost: fuelInfo.expectedCost,
          fuelActualCost: fuelInfo.actualCost,
          fuelCostDiff: fuelInfo.costDiff,
          upCheckerCounter: upChk.counter,
          upCheckerRoad: upChk.road,
          downCheckerCounter: downChk.counter,
          downCheckerRoad: downChk.road,
          supervisorDisplay,
          driverDisplay,
          isFullTrip,
          status: isFullTrip
            ? 'সমন্বিত (রেগুলার পূর্ণাঙ্গ ট্রিপ)'
            : upTrip
            ? 'ডাউন ট্রিপ অপেক্ষমাণ'
            : 'শুধুমাত্র ডাউন ট্রিপ',
          vehicleId: matchedVeh?.id || upTrip?.vehicleId || downTrip?.vehicleId,
          upTripId: upTrip?.id,
          downTripId: downTrip?.id,
          reconciliationId: matchedRecon?.id,
          expense: matchedExpense,
          operationalExpense,
          officeRentDeposit: officeInfo.officeRentDeposit,
          officeExtraCredit: officeInfo.officeExtraCredit,
          totalOfficeCredit: officeInfo.totalOfficeCredit,
          officeExtraDebit: officeInfo.officeExtraDebit,
          officeAccountResult: officeInfo.officeAccountResult,
          totalExpense,
          netBalance,
          completenessPercent: completeness.percent,
          isComplete100: completeness.isComplete,
        });
      }

      // 3. Process today's Night Hold UP trips (initiated today, returning tomorrow)
      group.todayUpNightHold.forEach((upTrip) => {
        const isNightHold = true;
        const isFullTrip = false;
        const dateDisplay = `${formatBengaliDate(date)} (আপ) [ফিরতি: ${formatBengaliDate(tomorrow)}]`;
        const upTime = `${formatTime12Hour(upTrip.departureTime)} ${upTrip.tripSequenceLabel ? `(${upTrip.tripSequenceLabel})` : ''}`;
        const downTime = `আগামীকাল (${formatBengaliDate(tomorrow)})`;
        const timeDiffDisplay = 'আগামীকাল গণনা';

        const upRoute = upTrip.routeName || '';
        const routeMerged = `${cleanRouteName(upRoute)} (নাইট হোল্ড আপ)`;

        const upKm = getRouteDistance(routes, upTrip.routeId, upTrip.routeName);
        const distanceKmDisplay = `${toBengaliDigits(upKm)} কিমি (আপ)`;

        const upBookedSeats = upTrip.totalBookedSeats || 0;
        const upFares = getScheduleFareBreakdown(upTrip);

        const upSeatsAndFare = `${toBengaliDigits(upBookedSeats)} সিট | ${formatTaka(upFares.total)}`;
        const downSeatsAndFare = '-';
        const totalSeatsAndFare = `${toBengaliDigits(upBookedSeats)} সিট | ${formatTaka(upFares.total)}`;

        const matchedRecon = findRecon(upTrip, undefined);
        const matchedVeh = vehicleByReg.get(normalizeRegNo(vehReg));
        const seatCap = matchedVeh?.seatCapacity || upTrip.seatCapacity || 42;
        const hasEC = Boolean(matchedVeh?.hasEngineCoverSeats ?? upTrip.hasEngineCoverSeats);
        const effSeats = getEffectiveSeatCapacity(seatCap, hasEC);
        const seatCapacityLabel = `${toBengaliDigits(effSeats)} আসন${hasEC ? ' (ইঞ্জিনসহ)' : ''}`;
        const upVehicleRent = Number(upTrip.vehicleRent ?? routeRentMap.get(upTrip.routeId) ?? 0);
        const fuelInfo = getFuelForVehicleOnDate(vehReg, date, matchedRecon?.id);
        const upChk = extractCheckerPair(upTrip);
        const matchedExpense = findMatchingTripExpense(tripExpenses, {
          operationalDate: date,
          vehicleRegNo: vehReg,
          vehicleId: matchedVeh?.id || upTrip.vehicleId,
          upTripId: upTrip.id,
          reconciliationId: matchedRecon?.id,
        });
        const operationalExpense = computeTripExpenseTotal(matchedExpense);
        const officeInfo = extractOfficeAccountBreakdown(matchedExpense);
        const totalExpense = Math.round((fuelInfo.actualCost + upVehicleRent + operationalExpense) * 100) / 100;
        const netBalance = Math.round(((upFares.total - totalExpense) + officeInfo.officeAccountResult) * 100) / 100;
        const completeness = evaluateTripCompleteness({
          upTrip,
          downTrip: undefined,
          hasFuelData: fuelInfo.literDiff !== null || fuelInfo.actualCost > 0,
          expense: matchedExpense,
          reconciliation: matchedRecon,
        });

        rows.push({
          id: `row-today-nh-${autoSl}-${vehReg}`,
          autoSerial: autoSl++,
          dateDisplay,
          operationalDate: date,
          isNightHold: true,
          vehicleRegNo: vehReg,
          seatCapacityLabel,
          vehicleOwnerName: upTrip.vehicleOwnerName || matchedVeh?.ownerName || 'সাধারণ',
          vehicleOwnerPhone: matchedVeh?.ownerPhone,
          upTime,
          upTripNo: upTrip.tripNo,
          downTime,
          downTripNo: undefined,
          timeDiffDisplay,
          timeDiffMinutes: 0,
          routeMerged,
          distanceKmDisplay,
          totalDistanceKm: upKm,
          fuelTotalKm: fuelInfo.fuelTotalKm,
          upSeatsAndFare,
          upBookedSeats,
          upSeatFare: upFares.seat,
          upCargoFare: upFares.cargo,
          upFare: upFares.total,
          downSeatsAndFare,
          downBookedSeats: 0,
          downSeatFare: 0,
          downCargoFare: 0,
          downFare: 0,
          totalSeatsAndFare,
          combinedSeats: upBookedSeats,
          combinedSeatFare: upFares.seat,
          combinedCargoFare: upFares.cargo,
          combinedFare: upFares.total,
          upVehicleRent,
          downVehicleRent: 0,
          totalVehicleRent: upVehicleRent,
          fuelExpectedLiters: fuelInfo.expectedLiters,
          fuelActualLiters: fuelInfo.actualLiters,
          fuelLiterDiff: fuelInfo.literDiff,
          fuelExpectedCost: fuelInfo.expectedCost,
          fuelActualCost: fuelInfo.actualCost,
          fuelCostDiff: fuelInfo.costDiff,
          upCheckerCounter: upChk.counter,
          upCheckerRoad: upChk.road,
          downCheckerCounter: null,
          downCheckerRoad: null,
          supervisorDisplay: upTrip.supervisor || '-',
          driverDisplay: upTrip.driver || '-',
          isFullTrip: false,
          status: 'নাইট হোল্ড (আগামীকাল ফিরতি দিনে ট্রিপ কাউন্ট হবে)',
          vehicleId: matchedVeh?.id || upTrip.vehicleId,
          upTripId: upTrip.id,
          reconciliationId: matchedRecon?.id,
          expense: matchedExpense,
          operationalExpense,
          officeRentDeposit: officeInfo.officeRentDeposit,
          officeExtraCredit: officeInfo.officeExtraCredit,
          totalOfficeCredit: officeInfo.totalOfficeCredit,
          officeExtraDebit: officeInfo.officeExtraDebit,
          officeAccountResult: officeInfo.officeAccountResult,
          totalExpense,
          netBalance,
          completenessPercent: completeness.percent,
          isComplete100: completeness.isComplete,
        });
      });
    });

    return rows;
  }, [schedules, routes, vehicles, fuelEntries, reconciliations, tripExpenses, fuelSettings.fuelPricePerLiter, date]);

  // Client Filtered Rows
  const filteredRows = tableRows.filter((row) => {
    if (vehicleFilter !== 'ALL' && row.vehicleRegNo !== vehicleFilter) return false;
    if (tripTypeFilter === 'COMPLETE_100' && !row.isComplete100) return false;
    if (tripTypeFilter === 'EXPENSE_PENDING' && Boolean(row.expense)) return false;
    if (tripTypeFilter === 'FULL_TRIPS' && !row.isFullTrip) return false;
    if (tripTypeFilter === 'NIGHT_HOLD' && !row.isNightHold) return false;
    if (tripTypeFilter === 'PENDING' && row.isFullTrip) return false;

    if (!searchTerm.trim()) return true;
    const term = searchTerm.toLowerCase();
    return (
      row.vehicleRegNo.toLowerCase().includes(term) ||
      row.routeMerged.toLowerCase().includes(term) ||
      row.supervisorDisplay.toLowerCase().includes(term) ||
      row.driverDisplay.toLowerCase().includes(term)
    );
  });

  const dbRouteGroups = useMemo(() => {
    const groups = new Map<string, DatabaseRow[]>();
    for (const row of filteredRows) {
      const routeLabel = row.routeMerged?.trim() || 'অনির্ধারিত রুট';
      if (!groups.has(routeLabel)) groups.set(routeLabel, []);
      groups.get(routeLabel)!.push(row);
    }
    return Array.from(groups.entries())
      .map(([routeLabel, items]) => ({
        routeLabel,
        routeNumber: extractRouteNumber(routeLabel),
        items,
      }))
      .sort((a, b) => {
        if (a.routeNumber !== b.routeNumber) return a.routeNumber - b.routeNumber;
        return a.routeLabel.localeCompare(b.routeLabel, 'bn');
      });
  }, [filteredRows]);

  // KPI Calculations
  const stats = useMemo(() => {
    const fullTrips = tableRows.filter((r) => r.isFullTrip).length;
    const complete100Count = tableRows.filter((r) => r.isComplete100).length;
    const expensePendingCount = tableRows.filter((r) => !r.expense).length;
    const nightHoldTrips = tableRows.filter((r) => r.isNightHold && r.isFullTrip).length;
    const pendingTrips = tableRows.filter((r) => !r.isFullTrip).length;
    const totalSeats = tableRows.reduce((sum, r) => sum + r.combinedSeats, 0);
    const totalSeatFare = tableRows.reduce((sum, r) => sum + r.combinedSeatFare, 0);
    const totalCargoFare = tableRows.reduce((sum, r) => sum + r.combinedCargoFare, 0);
    const totalFare = totalSeatFare + totalCargoFare;
    const totalDistance = tableRows.reduce((sum, r) => sum + r.totalDistanceKm, 0);
    const totalOperationalExpense = tableRows.reduce((sum, r) => sum + r.operationalExpense, 0);
    const totalFuelCost = tableRows.reduce((sum, r) => sum + r.fuelActualCost, 0);
    const totalVehicleRent = tableRows.reduce((sum, r) => sum + r.totalVehicleRent, 0);
    const totalOfficeCredit = tableRows.reduce((sum, r) => sum + r.totalOfficeCredit, 0);
    const totalOfficeDebit = tableRows.reduce((sum, r) => sum + r.officeExtraDebit, 0);
    const totalOfficeAccountResult = Math.round((totalOfficeCredit - totalOfficeDebit) * 100) / 100;
    const totalExpense = totalOperationalExpense + totalFuelCost + totalVehicleRent;
    const totalNetBalance = Math.round(((totalFare - totalExpense) + totalOfficeAccountResult) * 100) / 100;

    return {
      fullTrips,
      complete100Count,
      expensePendingCount,
      nightHoldTrips,
      pendingTrips,
      totalSeats,
      totalSeatFare,
      totalCargoFare,
      totalFare,
      totalDistance,
      totalOperationalExpense,
      totalFuelCost,
      totalVehicleRent,
      totalOfficeCredit,
      totalOfficeDebit,
      totalOfficeAccountResult,
      totalExpense,
      totalNetBalance,
    };
  }, [tableRows]);

  // Filtered rows totals for the table footer
  const filteredTotals = useMemo(() => {
    return filteredRows.reduce(
      (acc, r) => {
        acc.fullTrips += r.isFullTrip ? 1 : 0;
        acc.complete100Count += r.isComplete100 ? 1 : 0;
        acc.distance += r.totalDistanceKm;
        acc.upSeats += r.upBookedSeats;
        acc.upSeatFare += r.upSeatFare;
        acc.upCargoFare += r.upCargoFare;
        acc.upFare += r.upFare;
        acc.downSeats += r.downBookedSeats;
        acc.downSeatFare += r.downSeatFare;
        acc.downCargoFare += r.downCargoFare;
        acc.downFare += r.downFare;
        acc.totalSeats += r.combinedSeats;
        acc.totalSeatFare += r.combinedSeatFare;
        acc.totalCargoFare += r.combinedCargoFare;
        acc.totalFare += r.combinedFare;
        acc.totalVehicleRent += r.totalVehicleRent;
        acc.operationalExpense += r.operationalExpense;
        acc.officeRentDeposit += r.officeRentDeposit;
        acc.officeExtraCredit += r.officeExtraCredit;
        acc.totalOfficeCredit += r.totalOfficeCredit;
        acc.officeExtraDebit += r.officeExtraDebit;
        acc.officeAccountResult = Math.round((acc.officeAccountResult + r.officeAccountResult) * 100) / 100;
        acc.totalExpense += r.totalExpense;
        acc.netBalance = Math.round((acc.netBalance + r.netBalance) * 100) / 100;
        acc.fuelActualLiters += r.fuelActualLiters;
        acc.fuelExpectedLiters += r.fuelExpectedLiters;
        acc.fuelActualCost += r.fuelActualCost;
        acc.fuelExpectedCost += r.fuelExpectedCost;
        if (r.fuelLiterDiff !== null) {
          acc.fuelLiterDiff += r.fuelLiterDiff;
          acc.hasFuelData = true;
        }
        if (r.fuelCostDiff !== null) {
          acc.fuelDiff += r.fuelCostDiff;
          acc.hasFuelData = true;
        }
        return acc;
      },
      {
        fullTrips: 0,
        complete100Count: 0,
        distance: 0,
        upSeats: 0,
        upSeatFare: 0,
        upCargoFare: 0,
        upFare: 0,
        downSeats: 0,
        downSeatFare: 0,
        downCargoFare: 0,
        downFare: 0,
        totalSeats: 0,
        totalSeatFare: 0,
        totalCargoFare: 0,
        totalFare: 0,
        totalVehicleRent: 0,
        operationalExpense: 0,
        officeRentDeposit: 0,
        officeExtraCredit: 0,
        totalOfficeCredit: 0,
        officeExtraDebit: 0,
        officeAccountResult: 0,
        totalExpense: 0,
        netBalance: 0,
        fuelActualLiters: 0,
        fuelExpectedLiters: 0,
        fuelActualCost: 0,
        fuelExpectedCost: 0,
        fuelLiterDiff: 0,
        fuelDiff: 0,
        hasFuelData: false,
      }
    );
  }, [filteredRows]);

  const whatsappOwnerItems: OwnerReportSummaryItem[] = useMemo(() => {
    const grouped = new Map<
      string,
      {
        ownerName: string;
        ownerPhone: string;
        vehicles: Set<string>;
        tripCount: number;
        bookedSeats: number;
        seatFare: number;
        cargoFare: number;
        totalFare: number;
        fuelExpectedCost: number;
        fuelActualCost: number;
        fuelCostDiff: number;
        hasFuel: boolean;
        operationalExpense: number;
        totalVehicleRent: number;
        officeAccountResult: number;
        netBalance: number;
      }
    >();

    filteredRows.forEach((r) => {
      const ownerName = r.vehicleOwnerName || 'সাধারণ';
      if (!grouped.has(ownerName)) {
        grouped.set(ownerName, {
          ownerName,
          ownerPhone: r.vehicleOwnerPhone || '',
          vehicles: new Set(),
          tripCount: 0,
          bookedSeats: 0,
          seatFare: 0,
          cargoFare: 0,
          totalFare: 0,
          fuelExpectedCost: 0,
          fuelActualCost: 0,
          fuelCostDiff: 0,
          hasFuel: false,
          operationalExpense: 0,
          totalVehicleRent: 0,
          officeAccountResult: 0,
          netBalance: 0,
        });
      }
      const g = grouped.get(ownerName)!;
      g.vehicles.add(r.vehicleRegNo);
      if (!g.ownerPhone && r.vehicleOwnerPhone) g.ownerPhone = r.vehicleOwnerPhone;
      const rowTripUnits =
        r.upTripNo || r.downTripNo
          ? (r.upTripNo ? 0.5 : 0) + (r.downTripNo ? 0.5 : 0)
          : r.isFullTrip
          ? 1
          : 0.5;
      g.tripCount = Math.round((g.tripCount + rowTripUnits) * 10) / 10;
      g.bookedSeats += r.combinedSeats;
      g.seatFare += r.combinedSeatFare;
      g.cargoFare += r.combinedCargoFare;
      g.totalFare += r.combinedFare;
      g.operationalExpense += r.operationalExpense;
      g.totalVehicleRent += r.totalVehicleRent;
      g.officeAccountResult = Math.round((g.officeAccountResult + r.officeAccountResult) * 100) / 100;
      g.netBalance = Math.round((g.netBalance + r.netBalance) * 100) / 100;
      if (r.fuelCostDiff !== null) {
        g.fuelExpectedCost += r.fuelExpectedCost;
        g.fuelActualCost += r.fuelActualCost;
        g.fuelCostDiff += r.fuelCostDiff;
        g.hasFuel = true;
      }
    });

    return Array.from(grouped.values()).map((g) => ({
      ownerName: g.ownerName,
      ownerPhone: g.ownerPhone,
      vehicles: Array.from(g.vehicles),
      tripCount: g.tripCount,
      bookedSeats: g.bookedSeats,
      seatFare: g.seatFare,
      cargoFare: g.cargoFare,
      totalFare: g.totalFare,
      fuelExpectedCost: g.hasFuel ? g.fuelExpectedCost : undefined,
      fuelActualCost: g.hasFuel ? g.fuelActualCost : undefined,
      fuelCostDiff: g.hasFuel ? g.fuelCostDiff : null,
      customLines: [
        `ট্রিপ খরচ (টোল/খোরাকি): ${formatTaka(g.operationalExpense)}`,
        `গাড়ি ভাড়া: ${formatTaka(g.totalVehicleRent)}`,
        `অফিস হিসাব (জমা - খরচ): ${formatSignedTaka(g.officeAccountResult)}`,
        `নিট উদ্বৃত্ত (ওয়েবিল সমতুল্য): ${formatTaka(g.netBalance)}`,
      ],
    }));
  }, [filteredRows]);

  // Export CSV with UTF-8 BOM
  const handleExportCSV = () => {
    const headers = isDriver
      ? [
          'সিরিয়াল',
          'তারিখ',
          'গাড়ি নাম্বার',
          'আসন সংখ্যা',
          'নাইট হোল্ড',
          'আপ সময় - ডাউন সময়',
          'সময় ব্যবধান',
          'রুট সমূহ',
          'মোট দূরত্ব (কিমি)',
          'মোট ফুয়েল (লিটার)',
          'ফুয়েল (+/- লিঃ)',
          'আপ সিট বুকড',
          'ডাউন সিট বুকড',
          'মোট সিট বুকড',
          'চেকার আপ (কাউঃ+রোড=মোট)',
          'চেকার ডাউন (কাউঃ+রোড=মোট)',
          'সুপারভাইজার / ড্রাইভার',
          'স্ট্যাটাস',
        ]
      : [
          'সিরিয়াল',
          'তারিখ',
          'গাড়ি নাম্বার',
          'আসন সংখ্যা',
          'নাইট হোল্ড',
          'আপ সময় - ডাউন সময়',
          'সময় ব্যবধান',
          'রুট সমূহ',
          'মোট দূরত্ব (কিমি)',
          'মোট ফুয়েল (লিটার)',
          'ফুয়েল মূল্য (৳)',
          'ফুয়েল (+/- লিঃ)',
          'ফুয়েল (+/- ৳)',
          'আপ সিট বুকড',
          'আপ যাত্রী ভাড়া (৳)',
          'আপ মালের ভাড়া (৳)',
          'ডাউন সিট বুকড',
          'ডাউন যাত্রী ভাড়া (৳)',
          'ডাউন মালের ভাড়া (৳)',
          'মোট সিট বুকড',
          'মোট যাত্রী ভাড়া (৳)',
          'মোট মালের ভাড়া (৳)',
          'সর্বমোট টাকা (৳)',
          'গাড়ি ভাড়া (আপ+ডাউন) (৳)',
          'ট্রিপ খরচ (টোল+খোরাকি+অন্যান্য) (৳)',
          'অফিস হিসাব — ভাড়া ও অতিরিক্ত জমা (৳)',
          'অফিস হিসাব — অতিরিক্ত খরচ (৳)',
          'অফিস হিসাব রেজাল্ট (জমা - খরচ) (৳)',
          'সর্বমোট ব্যয় (৳)',
          'নিট উদ্বৃত্ত / ওয়েবিল রেজাল্ট (৳)',
          'পূর্ণাঙ্গতা %',
          'চেকার আপ (কাউঃ+রোড=মোট)',
          'চেকার ডাউন (কাউঃ+রোড=মোট)',
          'সুপারভাইজার / ড্রাইভার',
          'স্ট্যাটাস',
        ];

    const rows = filteredRows.map((r) =>
      isDriver
        ? [
            r.autoSerial,
            `"${r.dateDisplay}"`,
            `"${r.vehicleRegNo}"`,
            `"${r.seatCapacityLabel}"`,
            r.isNightHold ? 'হ্যাঁ' : 'না',
            `"${r.upTime} - ${r.downTime}"`,
            `"${r.timeDiffDisplay}"`,
            `"${r.routeMerged}"`,
            `"${r.distanceKmDisplay}"`,
            r.fuelActualLiters || 0,
            r.fuelLiterDiff !== null ? r.fuelLiterDiff : '-',
            r.upBookedSeats,
            r.downBookedSeats,
            r.combinedSeats,
            r.upCheckerCounter !== null && r.upCheckerRoad !== null
              ? `"${r.upCheckerCounter}+${r.upCheckerRoad}=${r.upCheckerCounter + r.upCheckerRoad}"`
              : '"-"',
            r.downCheckerCounter !== null && r.downCheckerRoad !== null
              ? `"${r.downCheckerCounter}+${r.downCheckerRoad}=${r.downCheckerCounter + r.downCheckerRoad}"`
              : '"-"',
            `"${r.supervisorDisplay} / ${r.driverDisplay}"`,
            `"${r.status}"`,
          ]
        : [
            r.autoSerial,
            `"${r.dateDisplay}"`,
            `"${r.vehicleRegNo}"`,
            `"${r.seatCapacityLabel}"`,
            r.isNightHold ? 'হ্যাঁ' : 'না',
            `"${r.upTime} - ${r.downTime}"`,
            `"${r.timeDiffDisplay}"`,
            `"${r.routeMerged}"`,
            `"${r.distanceKmDisplay}"`,
            r.fuelActualLiters || 0,
            r.fuelActualCost || 0,
            r.fuelLiterDiff !== null ? r.fuelLiterDiff : '-',
            r.fuelCostDiff !== null ? r.fuelCostDiff : '-',
            r.upBookedSeats,
            r.upSeatFare,
            r.upCargoFare,
            r.downBookedSeats,
            r.downSeatFare,
            r.downCargoFare,
            r.combinedSeats,
            r.combinedSeatFare,
            r.combinedCargoFare,
            r.combinedFare,
            r.totalVehicleRent,
            r.operationalExpense,
            r.totalOfficeCredit,
            r.officeExtraDebit,
            r.officeAccountResult,
            r.totalExpense,
            r.netBalance,
            `${r.completenessPercent}%`,
            r.upCheckerCounter !== null && r.upCheckerRoad !== null
              ? `"${r.upCheckerCounter}+${r.upCheckerRoad}=${r.upCheckerCounter + r.upCheckerRoad}"`
              : '"-"',
            r.downCheckerCounter !== null && r.downCheckerRoad !== null
              ? `"${r.downCheckerCounter}+${r.downCheckerRoad}=${r.downCheckerCounter + r.downCheckerRoad}"`
              : '"-"',
            `"${r.supervisorDisplay} / ${r.driverDisplay}"`,
            `"${r.status}"`,
          ]
    );

    const csvContent =
      'data:text/csv;charset=utf-8,\uFEFF' +
      [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `trip_database_report_${date}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handlePrint = () => {
    printElementById('printable-database-report', `ডাটাবেইজ রিপোর্ট — ${formatBengaliDate(date)}`, printPaperSize);
  };

  const handleDownloadPDF = async () => {
    const pdfFormat = printPaperSize === 'legal-landscape' ? 'legal' : 'a4';
    try {
      await downloadElementAsPDF(
        'printable-database-report',
        `Trip-Database-${date}-${pdfFormat}.pdf`,
        'landscape',
        pdfFormat
      );
    } catch (err) {
      console.error('Database PDF export error:', err);
      printElementById('printable-database-report', `ডাটাবেইজ রিপোর্ট — ${formatBengaliDate(date)}`, printPaperSize);
    }
  };

  // Generate AI Summary optionally
  const handleGenerateAi = async () => {
    setAiLoading(true);
    setShowAiModal(true);
    try {
      const res = await api.getAiDailySummary(date);
      setAiReport(res.summary);
    } catch (err: any) {
      setAiReport('এআই বিশ্লেষণ লোড করা যায়নি: ' + (err.message || 'নেটওয়ার্ক সমস্যা'));
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="space-y-2 print:hidden">
      {/* Compact Header Card */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="bg-[#1d4ed8] px-3 py-2 text-white flex flex-col md:flex-row md:items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Database className="w-4 h-4 shrink-0 text-[#bfdbfe]" />
            <div className="min-w-0">
              <h1 className="text-xs sm:text-sm font-bold leading-tight truncate text-white">
                {isDriver
                  ? 'ড্রাইভার ট্রিপ ডাটাবেইজ — রুট, সময়, দূরত্ব ও ফুয়েল (লিটার)'
                  : 'ডাটাবেইজ — ট্রিপ সমন্বয়, নাইট হোল্ড ও পুর্নাঙ্গ রিপোর্ট'}
              </h1>
              <p className="hidden sm:block text-[10px] text-[#dbeafe] leading-tight truncate">
                {isDriver
                  ? 'আপ ও ডাউন ট্রিপ সময়, নাইট হোল্ড, রুট দূরত্ব, সিট ও ফুয়েল লিটার রেজিস্টার'
                  : 'আপ ও ডাউন ট্রিপ সমন্বয়, নাইট হোল্ড হিসাব, সময় ব্যবধান ও দূরত্ব রেজিস্টার'}
              </p>
            </div>
          </div>

          {/* Global Action Buttons */}
          <div className="flex items-center gap-1.5 overflow-x-auto flex-nowrap pb-0.5 shrink-0">
            <button
              type="button"
              onClick={fetchData}
              className="p-1.5 bg-[#1e40af] hover:bg-[#1d4ed8] text-white border border-[#3b82f6]/40 rounded-lg transition-colors cursor-pointer shrink-0"
              title="রিফ্রেশ"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>

            {!isDriver && (
              <button
                type="button"
                onClick={() => setShowWhatsAppModal(true)}
                className="px-2.5 py-1 bg-teal-600 hover:bg-teal-700 text-white border border-teal-500 rounded-lg text-[11px] font-bold shadow-2xs transition-all flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                title="পরিচালকদের মোবাইল নম্বরে হোয়াটসঅ্যাপে রিপোর্ট পাঠান"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>WA শেয়ার</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleExportCSV}
              className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white border border-emerald-500 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer shadow-2xs whitespace-nowrap shrink-0"
              title="এক্সেল ডাউনলোড"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel</span>
            </button>

            <select
              value={printPaperSize}
              onChange={(e) => setPrintPaperSize(e.target.value as 'legal-landscape' | 'A4-landscape')}
              className="px-2 py-1 bg-[#f8fafc] dark:bg-[#0b162c] text-[#1e3a8a] dark:text-white border border-slate-300 dark:border-[#1e3358] rounded-lg text-[11px] font-bold outline-none cursor-pointer whitespace-nowrap shrink-0"
              title="প্রিন্ট ও পিডিএফ পেইজ সাইজ"
            >
              <option value="legal-landscape">Legal ল্যান্ডস্কেপ</option>
              <option value="A4-landscape">A4 ল্যান্ডস্কেপ</option>
            </select>

            <button
              type="button"
              onClick={handleDownloadPDF}
              className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[11px] font-bold shadow-2xs transition-all flex items-center gap-1 cursor-pointer border border-rose-500 whitespace-nowrap shrink-0"
              title="শুধু ডাটা টেবিল পিডিএফ ডাউনলোড করুন"
            >
              <Download className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="px-2.5 py-1 bg-[#1d4ed8] hover:bg-[#1e40af] text-white border border-[#1e40af] rounded-lg text-[11px] font-bold shadow-2xs transition-all flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              title="শুধু ডাটা টেবিল প্রিন্ট / সেভ PDF"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>প্রিন্ট</span>
            </button>

            {!isDriver && (
              <button
                type="button"
                onClick={handleGenerateAi}
                className="px-2.5 py-1 bg-violet-600 hover:bg-violet-700 text-white border border-violet-500 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer shadow-2xs whitespace-nowrap shrink-0"
                title="এআই বিশ্লেষণ"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>ইনসাইটস</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Excel-Sheet KPI Summary Matrix (Zero-Money 3-Card for Driver, Full 6-Column for Staff/Managers) */}
      <div className="bg-slate-200 dark:bg-[#192944] border border-slate-200 dark:border-[#192944] rounded-xl overflow-hidden shadow-2xs">
        <div className={`grid gap-px ${isDriver ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6'}`}>
          {/* Full Trips */}
          <div className="bg-white dark:bg-[#0b1424] flex flex-col">
            <div className="bg-[#1e3a8a] px-2.5 py-1 flex items-center justify-between gap-1 text-white">
              <span className="text-[10px] font-bold truncate">
                {isDriver ? 'পূর্ণাঙ্গ ও রাউন্ড ট্রিপ' : 'পূর্ণাঙ্গ ও ১০০% ট্রিপ'}
              </span>
              <Award className="w-3 h-3 shrink-0 opacity-90 text-[#bfdbfe]" />
            </div>
            <div className="px-2.5 py-1.5">
              <div className="flex items-baseline justify-between gap-1">
                <span className="text-sm sm:text-base font-black text-[#1e3a8a] dark:text-white tabular-nums">
                  {toBengaliDigits(stats.fullTrips)}
                </span>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate">টি রাউন্ড</span>
              </div>
              {!isDriver && (
                <div className="text-[9.5px] font-bold text-[#16a34a] tabular-nums truncate">
                  ১০০% সম্পন্ন: {toBengaliDigits(stats.complete100Count)} টি
                </div>
              )}
            </div>
          </div>

          {/* Night Hold Trips */}
          <div className="bg-white dark:bg-[#0b1424] flex flex-col">
            <div className="bg-[#1d4ed8] px-2.5 py-1 flex items-center justify-between gap-1 text-white">
              <span className="text-[10px] font-bold truncate">নাইট হোল্ড ও বাকি</span>
              <Moon className="w-3 h-3 shrink-0 opacity-90" />
            </div>
            <div className="px-2.5 py-1.5">
              <div className="flex items-baseline justify-between gap-1">
                <span className="text-sm sm:text-base font-black text-[#1e3a8a] dark:text-white tabular-nums">
                  {toBengaliDigits(stats.nightHoldTrips)}
                </span>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate">নাইট ফিরতি</span>
              </div>
              <div className="text-[9.5px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
                অপেক্ষমাণ: {toBengaliDigits(stats.pendingTrips)} টি
              </div>
            </div>
          </div>

          {/* Total Booked Seats & Distance */}
          <div className="bg-white dark:bg-[#0b1424] flex flex-col">
            <div className="bg-[#1e3a8a] px-2.5 py-1 flex items-center justify-between gap-1 text-white">
              <span className="text-[10px] font-bold truncate">মোট সিট ও দূরত্ব</span>
              <User className="w-3 h-3 shrink-0 opacity-90 text-[#bfdbfe]" />
            </div>
            <div className="px-2.5 py-1.5">
              <div className="flex items-baseline justify-between gap-1">
                <span className="text-sm sm:text-base font-black text-[#1e3a8a] dark:text-white tabular-nums">
                  {toBengaliDigits(stats.totalSeats)}
                </span>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate">আসন</span>
              </div>
              <div className="text-[9.5px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
                দূরত্ব: {toBengaliDigits(stats.totalDistance)} কিমি
              </div>
            </div>
          </div>

          {!isDriver && (
            <>
              {/* Total Revenue */}
              <div className="bg-white dark:bg-[#0b1424] flex flex-col">
                <div className="bg-[#1d4ed8] px-2.5 py-1 flex items-center justify-between gap-1 text-white">
                  <span className="text-[10px] font-bold truncate">মোট আদায়</span>
                  <TrendingUp className="w-3 h-3 shrink-0 opacity-90" />
                </div>
                <div className="px-2.5 py-1.5">
                  <div className="text-sm sm:text-base font-black text-[#1d4ed8] dark:text-[#38bdf8] tabular-nums leading-tight">
                    {formatTaka(stats.totalFare)}
                  </div>
                  <div className="text-[9.5px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
                    সিট: {formatTaka(stats.totalSeatFare)} · মাল: {formatTaka(stats.totalCargoFare)}
                  </div>
                </div>
              </div>

              {/* Total Expense (Operational + Fuel + Vehicle Rent) */}
              <div className="bg-white dark:bg-[#0b1424] flex flex-col">
                <div className="bg-[#1e3a8a] px-2.5 py-1 flex items-center justify-between gap-1 text-white">
                  <span className="text-[10px] font-bold truncate">মোট ব্যয় (খরচ+ফুয়েল+ভাড়া)</span>
                  <Receipt className="w-3 h-3 shrink-0 opacity-90 text-[#bfdbfe]" />
                </div>
                <div className="px-2.5 py-1.5">
                  <div className="text-sm sm:text-base font-black text-[#dc2626] tabular-nums leading-tight">
                    {formatTaka(stats.totalExpense)}
                  </div>
                  <div className="text-[9.5px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
                    খরচ: {formatTaka(stats.totalOperationalExpense)} · ফুঃ: {formatTaka(stats.totalFuelCost)}
                  </div>
                </div>
              </div>

              {/* Net Balance (Synced with Waybill 3-Part Settlement) */}
              <div className="bg-white dark:bg-[#0b1424] flex flex-col">
                <div className="bg-[#1d4ed8] px-2.5 py-1 flex items-center justify-between gap-1 text-white">
                  <span className="text-[10px] font-bold truncate">নিট উদ্বৃত্ত ও অফিস হিসাব</span>
                  <Award className="w-3 h-3 shrink-0 opacity-90" />
                </div>
                <div className="px-2.5 py-1.5">
                  <div
                    className={`text-sm sm:text-base font-black tabular-nums leading-tight ${
                      stats.totalNetBalance >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'
                    }`}
                  >
                    {formatTaka(stats.totalNetBalance)}
                  </div>
                  <div className="text-[9.5px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
                    অফিস: {formatSignedTaka(stats.totalOfficeAccountResult)} · বাকি: {toBengaliDigits(stats.expensePendingCount)} টি
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Compact Filter Bar */}
      <div className="bg-white dark:bg-[#0b1424] p-2 rounded-xl border border-slate-200 dark:border-[#192944] shadow-2xs space-y-1.5">
        <div className="grid grid-cols-2 sm:grid-cols-12 gap-1.5 items-center">
          {/* Date Picker */}
          <div className="col-span-1 sm:col-span-3 flex items-center gap-1 bg-[#f8fafc] dark:bg-[#0d182b] px-2 h-8 rounded-lg border border-slate-200 dark:border-[#1e3358] text-[11px] font-semibold min-w-0">
            <Calendar className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#38bdf8] shrink-0" />
            <DateInput
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="bg-transparent outline-none cursor-pointer font-bold text-[#1e3a8a] dark:text-white w-full min-w-0"
            />
          </div>

          {/* Vehicle Dropdown */}
          <div className="col-span-1 sm:col-span-4 flex items-center gap-1 bg-[#f8fafc] dark:bg-[#0d182b] px-2 h-8 rounded-lg border border-slate-200 dark:border-[#1e3358] text-[11px] font-semibold min-w-0">
            <Bus className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#38bdf8] shrink-0" />
            <select
              value={vehicleFilter}
              onChange={(e) => setVehicleFilter(e.target.value)}
              className="bg-transparent outline-none cursor-pointer font-bold text-[#1e3a8a] dark:text-white w-full truncate"
            >
              <option value="ALL">সকল গাড়ি</option>
              {vehicles.map((v) => (
                <option key={v.id} value={v.regNo}>
                  {v.regNo}
                </option>
              ))}
            </select>
          </div>

          {/* Search Input */}
          <div className="col-span-2 sm:col-span-5 relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="গাড়ি, রুট, সুপারভাইজার বা ড্রাইভার..."
              className="w-full h-8 pl-8 pr-2.5 bg-[#f8fafc] dark:bg-[#0d182b] border border-slate-200 dark:border-[#1e3358] rounded-lg text-[11px] text-slate-900 dark:text-white outline-none focus:bg-white focus:ring-1 focus:ring-[#1d4ed8] font-medium"
            />
          </div>
        </div>

        {/* Trip Type Filter */}
        <div className="flex items-center vms-tab-group p-0.5 rounded-lg text-[11px] font-bold gap-1 overflow-x-auto flex-nowrap">
          <button
            type="button"
            onClick={() => setTripTypeFilter('ALL')}
            className={`px-2 py-1 rounded-md transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              tripTypeFilter === 'ALL' ? 'vms-tab-selected' : 'vms-tab-idle'
            }`}
          >
            সব ({toBengaliDigits(tableRows.length)})
          </button>
          {!isDriver && (
            <>
              <button
                type="button"
                onClick={() => setTripTypeFilter('COMPLETE_100')}
                className={`px-2 py-1 rounded-md transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  tripTypeFilter === 'COMPLETE_100' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                ১০০% ({toBengaliDigits(stats.complete100Count)})
              </button>
              <button
                type="button"
                onClick={() => setTripTypeFilter('EXPENSE_PENDING')}
                className={`px-2 py-1 rounded-md transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  tripTypeFilter === 'EXPENSE_PENDING' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                খরচ বাকি ({toBengaliDigits(stats.expensePendingCount)})
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setTripTypeFilter('FULL_TRIPS')}
            className={`px-2 py-1 rounded-md transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              tripTypeFilter === 'FULL_TRIPS' ? 'vms-tab-selected' : 'vms-tab-idle'
            }`}
          >
            রাউন্ড ({toBengaliDigits(stats.fullTrips)})
          </button>
          <button
            type="button"
            onClick={() => setTripTypeFilter('NIGHT_HOLD')}
            className={`px-2 py-1 rounded-md transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              tripTypeFilter === 'NIGHT_HOLD' ? 'vms-tab-selected' : 'vms-tab-idle'
            }`}
          >
            নাইট হোল্ড ({toBengaliDigits(stats.nightHoldTrips)})
          </button>
          <button
            type="button"
            onClick={() => setTripTypeFilter('PENDING')}
            className={`px-2 py-1 rounded-md transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              tripTypeFilter === 'PENDING' ? 'vms-tab-selected' : 'vms-tab-idle'
            }`}
          >
            ফিরতি বাকি ({toBengaliDigits(stats.pendingTrips)})
          </button>
        </div>
      </div>

      {/* Main Database Excel Sheet Card */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        {/* Card Header Bar */}
        <div className="bg-[#1e3a8a] px-3 py-2 text-white flex items-center justify-between gap-2 flex-nowrap overflow-x-auto">
          <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
            <span className="px-1.5 py-0.2 rounded bg-white/15 border border-white/25 text-white font-bold text-[10px] font-mono">
              {toBengaliDigits(filteredRows.length)}
            </span>
            <h3 className="text-xs font-bold">
              রুট ভিত্তিক ডাটাবেইজ সমন্বয় ড্রয়ার
            </h3>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                const next: Record<string, boolean> = {};
                dbRouteGroups.forEach((g) => {
                  next[g.routeLabel] = true;
                });
                setExpandedDbRoutes(next);
              }}
              className="px-2 py-0.5 rounded bg-white/15 hover:bg-white/25 text-white text-[10px] font-bold whitespace-nowrap cursor-pointer"
            >
              সব খুলুন
            </button>
            <button
              type="button"
              onClick={() => {
                const next: Record<string, boolean> = {};
                dbRouteGroups.forEach((g) => {
                  next[g.routeLabel] = false;
                });
                setExpandedDbRoutes(next);
              }}
              className="px-2 py-0.5 rounded bg-white/15 hover:bg-white/25 text-white text-[10px] font-bold whitespace-nowrap cursor-pointer"
            >
              সব বন্ধ করুন
            </button>
          </div>
        </div>

        {loading ? (
          <div className="py-12 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin text-[#1d4ed8]" />
            ডাটাবেইজ লোড হচ্ছে...
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="py-12 px-6 text-center bg-white">
            {tripTypeFilter === 'PENDING' ? (
              <div className="max-w-md mx-auto p-5 bg-[#eff6ff] rounded-2xl border border-[#bfdbfe]">
                <CheckCircle2 className="w-9 h-9 text-[#1d4ed8] mx-auto mb-2" />
                <h4 className="text-sm font-bold text-[#1e3a8a]">কোনো ট্রিপ অপেক্ষমাণ নেই!</h4>
                <p className="text-xs text-[#1d4ed8] mt-1">
                  আজকের সকল গাড়ির আপ ও ডাউন ট্রিপ সফলভাবে সমন্বয় করা হয়েছে।
                </p>
              </div>
            ) : (
              <div>
                <div className="w-12 h-12 rounded-2xl bg-[#f8fafc] text-[#1d4ed8] border border-slate-200 flex items-center justify-center mx-auto mb-2">
                  <Database className="w-6 h-6" />
                </div>
                <h4 className="text-sm font-bold text-slate-800">ডাটাবেইজে কোনো ট্রিপ এন্ট্রি নেই</h4>
                <p className="text-xs text-slate-500 max-w-md mx-auto mt-1">
                  শিডিউল মেকার থেকে আপ ট্রিপ ও ডাউন কাউন্টার থেকে ফিরতি ট্রিপ তৈরি হলে স্বয়ংক্রিয়ভাবে এখানে পুর্নাঙ্গ সমন্বিত ডাটা প্রদর্শিত হবে।
                </p>
              </div>
            )}
          </div>
        ) : (
          <div className="p-2 space-y-1.5">
            {dbRouteGroups.map((group, gIdx) => {
              const isOpen =
                expandedDbRoutes[group.routeLabel] !== undefined
                  ? expandedDbRoutes[group.routeLabel]
                  : gIdx === 0;
              const groupSeats = group.items.reduce((s, r) => s + r.combinedSeats, 0);
              const groupFare = group.items.reduce((s, r) => s + r.combinedFare, 0);
              const groupNet = group.items.reduce((s, r) => s + r.netBalance, 0);

              return (
                <div
                  key={group.routeLabel}
                  className="border border-slate-200 rounded-lg overflow-hidden bg-white"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedDbRoutes((prev) => ({
                        ...prev,
                        [group.routeLabel]: !isOpen,
                      }))
                    }
                    className="w-full px-3 py-2 bg-[#eff6ff] hover:bg-[#dbeafe] flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {isOpen ? (
                        <ChevronDown className="w-4 h-4 text-[#1d4ed8] shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-[#1d4ed8] shrink-0" />
                      )}
                      <span className="text-xs font-extrabold text-[#1e3a8a] truncate">
                        {group.routeLabel}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-[10.5px] font-bold shrink-0 whitespace-nowrap tabular-nums">
                      <span className="text-[#1d4ed8]">
                        {toBengaliDigits(group.items.length)} গাড়ি · {toBengaliDigits(groupSeats)} সিট
                      </span>
                      {!isDriver && (
                        <>
                          <span className="text-[#16a34a]">আয় {formatTaka(groupFare)}</span>
                          <span className={groupNet >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'}>
                            নিট {formatTaka(groupNet)}
                          </span>
                        </>
                      )}
                    </div>
                  </button>

                  {isOpen && (
                    <div className="overflow-x-auto border-t border-slate-200">
                      <table className="w-full text-xs text-left border-collapse border-t border-slate-200">
                        <thead className="bg-[#1d4ed8] text-white font-bold border-b border-[#1e40af] sticky top-0 z-10">
                          <tr>
                            <th className="px-2 py-1.5 text-center w-9 border-r border-blue-600/60">ক্র.</th>
                            <th className="px-2 py-1.5 border-r border-blue-600/60 min-w-[92px]">তারিখ</th>
                            <th className="px-2 py-1.5 border-r border-blue-600/60 min-w-[105px]">গাড়ি ও আসন</th>
                            <th className="px-2 py-1.5 text-center border-r border-blue-600/60 min-w-[60px]">নাইট হোল্ড</th>
                            <th className="px-2 py-1.5 border-r border-blue-600/60 min-w-[125px]">আপ - ডাউন সময়</th>
                            <th className="px-2 py-1.5 border-r border-blue-600/60 min-w-[150px]">রুট সমূহ</th>
                            <th className="px-2 py-1.5 border-r border-blue-600/60 min-w-[155px] bg-[#1e40af]">
                              {isDriver
                                ? 'দুরত্ব / মোট কিমি / ফুয়েল (লিটার)'
                                : 'দুরত্ব / মোট কিমি / লিটার / মূল্য (+/-)'}
                            </th>
                            <th className="px-2 py-1.5 border-r border-blue-600/60 min-w-[100px] bg-[#1e40af]">
                              {isDriver ? 'আপ (সিট)' : 'আপ (সিট / যাত্রী / মাল)'}
                            </th>
                            <th className="px-2 py-1.5 border-r border-blue-600/60 min-w-[100px] bg-[#1e40af]">
                              {isDriver ? 'ডাউন (সিট)' : 'ডাউন (সিট / যাত্রী / মাল)'}
                            </th>
                            <th className="px-2 py-1.5 border-r border-blue-600/60 min-w-[100px] bg-[#1e3a8a] font-black">
                              {isDriver ? 'মোট (সিট)' : 'মোট (সিট / যাত্রী / মাল)'}
                            </th>
                            {!isDriver && (
                              <>
                                <th className="px-2 py-1.5 border-r border-blue-600/60 min-w-[85px] text-right bg-[#1e40af]">গাড়ি ভাড়া</th>
                                <th className="px-2 py-1.5 border-r border-blue-600/60 min-w-[110px] text-right bg-[#1e40af]">ট্রিপ খরচ</th>
                                <th className="px-2 py-1.5 border-r border-blue-600/60 min-w-[115px] text-right bg-[#1e40af]">অফিস হিসাব</th>
                                <th className="px-2 py-1.5 border-r border-blue-600/60 min-w-[115px] text-right bg-[#1e3a8a] font-black">নিট উদ্বৃত্ত ও ১০০%</th>
                              </>
                            )}
                            <th className="px-2 py-1.5 border-r border-blue-600/60 min-w-[140px] bg-[#1e40af]">চেকার এক্টিভিটি (আপ / ডাউন)</th>
                            <th className="px-2 py-1.5 min-w-[115px]">সুপারভাইজার / ড্রাইভার</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 font-medium">
                          {group.items.map((row) => {
                  const fuelTone = getFuelDiffTone(row.fuelLiterDiff, isDriver ? null : row.fuelCostDiff);
                  const fuelBadgeClass =
                    fuelTone === 'MORE'
                      ? 'vms-info-chip dark:!border-[#ffb020]/45'
                      : fuelTone === 'LESS'
                      ? 'vms-info-chip dark:!border-[#00ff7f]/45'
                      : 'vms-info-chip dark:!border-[#00f0ff]/45';

                  return (
                    <tr
                      key={row.id}
                      className="odd:bg-white even:bg-[#f1f5f9] hover:bg-[#eff6ff] transition-colors"
                    >
                      {/* 1. ক্রমিক */}
                      <td className="px-2 py-1.5 text-center font-bold border-r border-slate-200">
                        <span className="w-5 h-5 vms-info-chip inline-flex items-center justify-center font-mono text-[11px] font-bold">
                          {toBengaliDigits(row.autoSerial)}
                        </span>
                      </td>

                      {/* 2. তারিখ */}
                      <td className="px-2 py-1.5 border-r border-slate-200">
                        <div className="font-bold text-slate-900 leading-tight text-[11px]">{row.dateDisplay}</div>
                        {row.isNightHold && (
                          <span className="inline-flex items-center gap-0.5 text-[9px] font-bold vms-info-chip px-1.5 py-0.2 mt-0.5">
                            <Moon className="w-2.5 h-2.5 text-[#d97706] dark:text-[#ffd000]" />
                            <span>নাইট হোল্ড</span>
                          </span>
                        )}
                      </td>

                      {/* 3. গাড়ি নাম্বার ও আসন সংখ্যা */}
                      <td className="px-2 py-1.5 border-r border-slate-200">
                        <div className="font-black text-slate-900 font-mono flex items-center gap-1">
                          <Bus className="w-3 h-3 text-[#1d4ed8] shrink-0" />
                          <span>{row.vehicleRegNo}</span>
                        </div>
                        <div className="text-[10px] text-[#1d4ed8] font-bold">
                          আসন: {row.seatCapacityLabel}
                        </div>
                      </td>

                      {/* 4. নাইট হোল্ড */}
                      <td className="px-2 py-1.5 text-center border-r border-slate-200">
                        {row.isNightHold ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 vms-info-chip text-[10px] font-bold" title="নাইট হোল্ড">
                            <Moon className="w-3 h-3 text-[#d97706] dark:text-[#ffd000]" />
                            <span>হ্যাঁ</span>
                          </span>
                        ) : (
                          <span className="text-slate-400 text-[11px] font-semibold">না</span>
                        )}
                      </td>

                      {/* 5. আপ সময় - ডাউন সময় */}
                      <td className="px-2 py-1.5 border-r border-slate-200 tabular-nums">
                        <div className="font-bold text-[#1e3a8a] text-[11px]">
                          আপ: {row.upTime}
                        </div>
                        <div className="font-bold text-[#1d4ed8] text-[11px]">
                          ডাউন: {row.downTime}
                        </div>
                        <div className="inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 vms-info-chip font-bold text-[9.5px]">
                          <Clock className="w-2.5 h-2.5 text-[#1d63ff] dark:text-[#2b95ff] shrink-0" />
                          <span>{row.timeDiffDisplay}</span>
                        </div>
                      </td>

                      {/* 6. রুট সমূহ (সমন্বয় রেজাল্ট) */}
                      <td className="px-2 py-1.5 border-r border-slate-200">
                        <div className="font-bold text-slate-900 text-[11px] leading-snug">
                          {row.routeMerged}
                        </div>
                      </td>

                      {/* 7. দুরত্ব / মোট কিমি / ফুয়েল */}
                      <td className="px-2 py-1.5 border-r border-slate-200 tabular-nums">
                        <div className="flex items-center gap-1 font-mono text-[10.5px] font-bold text-slate-900">
                          <RouteIcon className="w-3 h-3 text-[#1d4ed8] shrink-0" />
                          <span>{row.distanceKmDisplay}</span>
                        </div>
                        {fuelTone !== 'NONE' ? (
                          <div className="mt-1 space-y-0.5">
                            <div className="text-[10px] text-slate-700 font-semibold">
                              লিঃ: {toBengaliDigits(row.fuelActualLiters)} (নিঃ {toBengaliDigits(row.fuelExpectedLiters)})
                              {!isDriver && ` · মূল্য: ${formatTaka(row.fuelActualCost)}`}
                            </div>
                            <span
                              className={`inline-block px-1.5 py-0.5 rounded font-bold text-[10px] border ${fuelBadgeClass}`}
                            >
                              {isDriver
                                ? formatSignedFuelLitersDiff(row.fuelLiterDiff)
                                : `${formatSignedFuelLitersDiff(row.fuelLiterDiff)} / ${formatSignedFuelCostDiff(row.fuelCostDiff)}`}
                            </span>
                          </div>
                        ) : (
                          <div className="text-[10px] text-slate-400 mt-0.5">ফুয়েল এন্ট্রি নেই</div>
                        )}
                      </td>

                      {/* 8. আপ */}
                      <td className="px-2 py-1.5 border-r border-slate-200 tabular-nums whitespace-nowrap">
                        <div className="text-[11px] font-extrabold text-[#1e3a8a]">
                          সিট: {toBengaliDigits(row.upBookedSeats)} টি
                        </div>
                        {!isDriver && (
                          <>
                            <div className="text-[10.5px] font-bold text-[#16a34a]">
                              যাত্রী: {formatTaka(row.upSeatFare)}
                            </div>
                            <div className="text-[10.5px] font-bold text-[#1d4ed8]">
                              মাল: {formatTaka(row.upCargoFare)}
                            </div>
                          </>
                        )}
                      </td>

                      {/* 9. ডাউন */}
                      <td className="px-2 py-1.5 border-r border-slate-200 tabular-nums whitespace-nowrap">
                        <div className="text-[11px] font-extrabold text-[#1e3a8a]">
                          সিট: {toBengaliDigits(row.downBookedSeats)} টি
                        </div>
                        {!isDriver && (
                          <>
                            <div className="text-[10.5px] font-bold text-[#16a34a]">
                              যাত্রী: {formatTaka(row.downSeatFare)}
                            </div>
                            <div className="text-[10.5px] font-bold text-[#1d4ed8]">
                              মাল: {formatTaka(row.downCargoFare)}
                            </div>
                          </>
                        )}
                      </td>

                      {/* 10. মোট */}
                      <td className="px-2 py-1.5 border-r border-slate-200 tabular-nums whitespace-nowrap">
                        <div className="text-[11px] font-black text-[#1e3a8a]">
                          সিট: {toBengaliDigits(row.combinedSeats)} টি
                        </div>
                        {!isDriver && (
                          <>
                            <div className="text-[10.5px] font-bold text-[#16a34a]">
                              যাত্রী: {formatTaka(row.combinedSeatFare)}
                            </div>
                            <div className="text-[10.5px] font-bold text-[#1d4ed8]">
                              মাল: {formatTaka(row.combinedCargoFare)}
                            </div>
                            <div className="text-[10.5px] font-black text-[#0f172a] dark:text-white border-t border-slate-200 dark:border-[#1e3358] mt-0.5 pt-0.5">
                              মোট: {formatTaka(row.combinedFare)}
                            </div>
                          </>
                        )}
                      </td>

                      {!isDriver && (
                        <>
                          {/* 11. গাড়ি ভাড়া (আপ + ডাউন) */}
                          <td className="px-2 py-1.5 border-r border-slate-200 text-right tabular-nums whitespace-nowrap">
                            <div className="font-black text-[#1d4ed8] text-xs">{formatTaka(row.totalVehicleRent)}</div>
                            {(row.upVehicleRent > 0 || row.downVehicleRent > 0) && (
                              <div className="text-[9.5px] text-slate-500">
                                {formatTaka(row.upVehicleRent)}+{formatTaka(row.downVehicleRent)}
                              </div>
                            )}
                          </td>

                          {/* 12. ট্রিপ খরচ (টোল + খোরাকি + মেরামত + অন্যান্য) */}
                          <td className="px-2 py-1.5 border-r border-slate-200 text-right tabular-nums whitespace-nowrap">
                            {row.expense ? (
                              <div>
                                <div className="font-black text-[#d97706] text-xs">
                                  {formatTaka(row.operationalExpense)}
                                </div>
                                <div className="text-[9.5px] text-slate-500 truncate max-w-[120px] ml-auto">
                                  টোল {formatTaka(row.expense.tollExpense)} · ভাতা {formatTaka(row.expense.driverAllowance + row.expense.supervisorAllowance + row.expense.helperAllowance)}
                                </div>
                              </div>
                            ) : (
                              <div className="text-[10px] font-bold text-slate-400">খরচ এন্ট্রি বাকি</div>
                            )}
                            <button
                              type="button"
                              onClick={() => setSelectedTripTarget(row)}
                              className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#eff6ff] hover:bg-[#dbeafe] text-[#1d4ed8] border border-[#bfdbfe] text-[10px] font-bold cursor-pointer"
                            >
                              <Receipt className="w-2.5 h-2.5" />
                              <span>{row.expense ? 'হালনাগাদ' : 'খরচ যোগ'}</span>
                            </button>
                          </td>

                          {/* 13. অফিস হিসাব (ভাড়া/অতিরিক্ত জমা - অতিরিক্ত খরচ = রেজাল্ট) */}
                          <td className="px-2 py-1.5 border-r border-slate-200 text-right tabular-nums whitespace-nowrap">
                            {row.totalOfficeCredit > 0 || row.officeExtraDebit > 0 ? (
                              <div>
                                <div
                                  className={`font-black text-xs ${
                                    row.officeAccountResult > 0
                                      ? 'text-[#16a34a]'
                                      : row.officeAccountResult < 0
                                      ? 'text-[#dc2626]'
                                      : 'text-slate-700'
                                  }`}
                                >
                                  {formatSignedTaka(row.officeAccountResult)}
                                </div>
                                <div className="text-[9.5px] text-[#16a34a] font-bold">
                                  জমা: {formatTaka(row.totalOfficeCredit)}
                                  {row.officeRentDeposit > 0 ? ' (ভাড়াসহ)' : ''}
                                </div>
                                <div className="text-[9.5px] text-[#dc2626] font-bold">
                                  অতিঃ খরচ: {formatTaka(row.officeExtraDebit)}
                                </div>
                              </div>
                            ) : (
                              <div className="text-[10px] font-semibold text-slate-400">
                                ৳ ০ (এন্ট্রি নেই)
                              </div>
                            )}
                          </td>

                          {/* 14. নিট উদ্বৃত্ত ও ১০০% পূর্ণতা */}
                          <td className="px-2 py-1.5 border-r border-slate-200 text-right tabular-nums whitespace-nowrap">
                            <div
                              className={`font-black text-xs ${
                                row.netBalance >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'
                              }`}
                            >
                              {formatTaka(row.netBalance)}
                            </div>
                            <div className="text-[9.5px] text-slate-500">
                              মোট ব্যয়: {formatTaka(row.totalExpense)}
                            </div>
                            <div className="mt-1 flex items-center justify-end gap-1">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9.5px] font-black border ${
                                  row.isComplete100
                                    ? 'bg-[#f0fdf4] dark:bg-emerald-950/50 text-[#16a34a] dark:text-[#34d399] border-[#bbf7d0] dark:border-emerald-800'
                                    : 'bg-[#eff6ff] dark:bg-[#112242] text-[#1e3a8a] dark:text-[#93c5fd] border-[#bfdbfe] dark:border-[#1e40af]'
                                }`}
                              >
                                {toBengaliDigits(row.completenessPercent)}%
                              </span>
                              <button
                                type="button"
                                onClick={() => setSelectedTripTarget(row)}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#1d4ed8] hover:bg-[#1e40af] text-white text-[9.5px] font-bold cursor-pointer"
                                title="১০০% পূর্ণাঙ্গ ট্রিপ শিট দেখুন"
                              >
                                <Eye className="w-2.5 h-2.5" />
                                <span>পূর্ণাঙ্গ ভিউ</span>
                              </button>
                            </div>
                          </td>
                        </>
                      )}

                      {/* চেকার এক্টিভিটি (আপ ও ডাউন) */}
                      <td className="px-2 py-2 border-r border-slate-200 tabular-nums text-[10.5px]">
                        <div className="font-bold text-[#1e3a8a]">
                          আপ: {row.upCheckerCounter !== null && row.upCheckerRoad !== null
                            ? `(${toBengaliDigits(row.upCheckerCounter)}+${toBengaliDigits(row.upCheckerRoad)}=${toBengaliDigits(row.upCheckerCounter + row.upCheckerRoad)})`
                            : 'এন্ট্রি নেই'}
                        </div>
                        <div className="font-bold text-[#1d4ed8] mt-0.5">
                          ডাউন: {row.downCheckerCounter !== null && row.downCheckerRoad !== null
                            ? `(${toBengaliDigits(row.downCheckerCounter)}+${toBengaliDigits(row.downCheckerRoad)}=${toBengaliDigits(row.downCheckerCounter + row.downCheckerRoad)})`
                            : 'এন্ট্রি নেই'}
                        </div>
                      </td>

                      {/* সুপারভাইজার / ড্রাইভার */}
                      <td className="px-2 py-2 font-semibold text-slate-800 text-[11px]">
                        <div className="flex items-center gap-1 text-[#1e3a8a]">
                          <User className="w-3 h-3 text-[#1d4ed8] shrink-0" />
                          <span>সুঃ {row.supervisorDisplay}</span>
                        </div>
                        <div className="text-slate-700 mt-0.5">
                          ড্রাঃ {row.driverDisplay}
                        </div>
                      </td>
                    </tr>
                          );
                        })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}

            {/* Grand Totals Bar across all visible routes */}
            <div className="px-3 py-2 bg-[#eff6ff] border border-[#bfdbfe] rounded-lg flex flex-wrap items-center justify-between gap-2 text-[11px] font-extrabold text-[#1e3a8a] tabular-nums">
              <span>
                সর্বমোট ({toBengaliDigits(filteredRows.length)} টি এন্ট্রি · {toBengaliDigits(filteredTotals.fullTrips)} পূর্ণাঙ্গ):
              </span>
              <div className="flex flex-wrap items-center gap-3">
                <span>সিট {toBengaliDigits(filteredTotals.totalSeats)} টি</span>
                <span>দূরত্ব {toBengaliDigits(filteredTotals.distance)} কিমি</span>
                {!isDriver && (
                  <>
                    <span className="text-[#16a34a]">আয় {formatTaka(filteredTotals.totalFare)}</span>
                    <span className="text-[#1d4ed8]">ভাড়া {formatTaka(filteredTotals.totalVehicleRent)}</span>
                    <span className="text-[#d97706]">খরচ {formatTaka(filteredTotals.operationalExpense)}</span>
                    <span className={filteredTotals.netBalance >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'}>
                      নিট {formatTaka(filteredTotals.netBalance)}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
      </div>

      {/* Printable Sheet (hidden on screen, visible ONLY during isolated Legal/A4 Landscape PDF/Print) */}
      <div
        id="printable-database-report"
        className="hidden print:block font-sans"
        style={{ backgroundColor: '#ffffff', color: '#0f172a', padding: '4px' }}
      >
        <div
          className="recon-print-header"
          style={{
            textAlign: 'center',
            borderBottom: '1.5px solid #0f172a',
            paddingBottom: '5px',
            marginBottom: '6px',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
            }}
          >
            <img
              src={resolveCompanyPrintLogoUrl(user?.company)}
              crossOrigin="anonymous"
              alt={user?.company?.name || 'লোগো'}
              style={{
                width: '30px',
                height: '30px',
                objectFit: 'contain',
                borderRadius: '5px',
                border: '1px solid #cbd5e1',
                backgroundColor: '#ffffff',
                flexShrink: 0,
              }}
            />
            <h2
              className="recon-company-name"
              style={{ fontSize: '18px', fontWeight: 800, color: '#0f172a', margin: 0, lineHeight: 1.3 }}
            >
              {user?.company?.name || 'কাউন্টার টিকেটিং'}
            </h2>
          </div>
          <div
            className="recon-subtitle"
            style={{ fontSize: '10.5px', fontWeight: 600, color: '#334155', marginTop: '2px', lineHeight: 1.35 }}
          >
            {isDriver
              ? `ট্রিপ ও ফুয়েল (লিটার) ডাটাবেইজ • তারিখ: ${formatBengaliDate(date)} • পূর্ণাঙ্গ রাউন্ড: ${toBengaliDigits(stats.fullTrips)} টি • মোট সিট: ${toBengaliDigits(stats.totalSeats)} টি • মোট দূরত্ব: ${toBengaliDigits(stats.totalDistance)} কিমি`
              : `ট্রিপ সমন্বয় ডাটাবেইজ • তারিখ: ${formatBengaliDate(date)} • ১০০% পূর্ণাঙ্গ: ${toBengaliDigits(stats.complete100Count)} টি • আদায়: ${formatTaka(stats.totalFare)} • ব্যয়: ${formatTaka(stats.totalExpense)} • অফিস হিসাব: ${formatSignedTaka(stats.totalOfficeAccountResult)} • নিট উদ্বৃত্ত: ${formatTaka(stats.totalNetBalance)}`}
          </div>
        </div>

        {/* Print Legal Landscape Narrow-Margin Table with Zebra Striping (#ffffff / #f1f5f9) */}
        <table
          className="report-table recon-compact-table"
          style={{
            width: '100%',
            tableLayout: 'fixed',
            borderCollapse: 'separate',
            borderSpacing: 0,
            borderTop: '1px solid #475569',
            borderLeft: '1px solid #475569',
            fontSize: isDriver ? '9px' : '8.2px',
            lineHeight: 1.38,
            backgroundColor: '#ffffff',
            color: '#0f172a',
          }}
        >
          {isDriver ? (
            <colgroup>
              <col style={{ width: '3.0%' }} />
              <col style={{ width: '7.5%' }} />
              <col style={{ width: '9.0%' }} />
              <col style={{ width: '4.5%' }} />
              <col style={{ width: '10.5%' }} />
              <col style={{ width: '13.5%' }} />
              <col style={{ width: '13.5%' }} />
              <col style={{ width: '6.5%' }} />
              <col style={{ width: '6.5%' }} />
              <col style={{ width: '6.5%' }} />
              <col style={{ width: '9.5%' }} />
              <col style={{ width: '9.5%' }} />
            </colgroup>
          ) : (
            <colgroup>
              <col style={{ width: '2.2%' }} />
              <col style={{ width: '5.3%' }} />
              <col style={{ width: '6.5%' }} />
              <col style={{ width: '3.0%' }} />
              <col style={{ width: '7.4%' }} />
              <col style={{ width: '9.2%' }} />
              <col style={{ width: '10.4%' }} />
              <col style={{ width: '7.2%' }} />
              <col style={{ width: '7.2%' }} />
              <col style={{ width: '7.8%' }} />
              <col style={{ width: '4.6%' }} />
              <col style={{ width: '5.8%' }} />
              <col style={{ width: '6.4%' }} />
              <col style={{ width: '6.4%' }} />
              <col style={{ width: '5.6%' }} />
              <col style={{ width: '5.0%' }} />
            </colgroup>
          )}
          <thead>
            <tr style={{ backgroundColor: '#e2e8f0', color: '#0f172a', fontWeight: 700, textAlign: 'center' }}>
              <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '5px 2px', lineHeight: 1.3 }}>ক্র.</th>
              <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '5px 2px', lineHeight: 1.3 }}>তারিখ</th>
              <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '5px 2px', lineHeight: 1.3 }}>গাড়ি ও আসন</th>
              <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '5px 2px', lineHeight: 1.3 }}>নাইট</th>
              <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '5px 2px', lineHeight: 1.3 }}>আপ সময় - ডাউন</th>
              <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '5px 2px', lineHeight: 1.3 }}>রুট সমূহ</th>
              <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '5px 2px', lineHeight: 1.3 }}>
                {isDriver ? 'দুরত্ব / ফুয়েল (লিঃ)' : 'দুরত্ব / ফুয়েল (+/-)'}
              </th>
              <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '5px 2px', lineHeight: 1.3 }}>
                {isDriver ? 'আপ (সিট)' : 'আপ (সিট/যাত্রী/মাল)'}
              </th>
              <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '5px 2px', lineHeight: 1.3 }}>
                {isDriver ? 'ডাউন (সিট)' : 'ডাউন (সিট/যাত্রী/মাল)'}
              </th>
              <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '5px 2px', lineHeight: 1.3 }}>
                {isDriver ? 'মোট সিট' : 'মোট আদায়'}
              </th>
              {!isDriver && (
                <>
                  <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '5px 2px', lineHeight: 1.3, textAlign: 'right' }}>গাড়ি ভাড়া</th>
                  <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '5px 2px', lineHeight: 1.3, textAlign: 'right' }}>ট্রিপ খরচ</th>
                  <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '5px 2px', lineHeight: 1.3, textAlign: 'right' }}>অফিস হিসাব</th>
                  <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '5px 2px', lineHeight: 1.3, textAlign: 'right' }}>নিট ও %</th>
                </>
              )}
              <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '5px 2px', lineHeight: 1.3 }}>চেকার</th>
              <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '5px 2px', lineHeight: 1.3 }}>স্টাফ</th>
            </tr>
          </thead>
          <tbody>
            {filteredRows.map((row, idx) => {
              const fuelTone = getFuelDiffTone(row.fuelLiterDiff, isDriver ? null : row.fuelCostDiff);
              const fuelColor =
                fuelTone === 'MORE' ? '#dc2626' : fuelTone === 'LESS' ? '#16a34a' : '#1d4ed8';

              return (
                <tr key={row.id} style={{ backgroundColor: idx % 2 === 1 ? '#f1f5f9' : '#ffffff' }}>
                  <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '4px 3px', lineHeight: 1.4, textAlign: 'center', fontWeight: 700 }}>
                    {toBengaliDigits(row.autoSerial)}
                  </td>
                  <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '4px 3px', lineHeight: 1.4, textAlign: 'center', fontWeight: 600 }}>
                    {row.dateDisplay}
                  </td>
                  <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '4px 3px', lineHeight: 1.4 }}>
                    <div style={{ fontWeight: 800, color: '#0f172a' }}>{row.vehicleRegNo}</div>
                    <div style={{ fontSize: '8px', color: '#1d4ed8', fontWeight: 700 }}>{row.seatCapacityLabel}</div>
                  </td>
                  <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '4px 3px', lineHeight: 1.4, textAlign: 'center', fontWeight: 700 }}>
                    {row.isNightHold ? '🌙 হ্যাঁ' : 'না'}
                  </td>
                  <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '4px 3px', lineHeight: 1.4, fontVariantNumeric: 'tabular-nums' }}>
                    <div style={{ fontWeight: 700, color: '#1e3a8a' }}>আপ: {row.upTime}</div>
                    <div style={{ fontWeight: 700, color: '#1d4ed8' }}>ডাঃ: {row.downTime}</div>
                    <div style={{ fontSize: '8px', color: '#334155', fontWeight: 700 }}>({row.timeDiffDisplay})</div>
                  </td>
                  <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '4px 3px', lineHeight: 1.4, fontWeight: 700 }}>
                    {row.routeMerged}
                  </td>
                  <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '4px 3px', lineHeight: 1.4, fontVariantNumeric: 'tabular-nums' }}>
                    <div style={{ fontWeight: 700, color: '#0f172a' }}>{row.distanceKmDisplay}</div>
                    {fuelTone !== 'NONE' && (
                      <>
                        <div style={{ fontSize: '8px', color: '#334155', fontWeight: 600 }}>
                          {toBengaliDigits(row.fuelActualLiters)}লিঃ ({toBengaliDigits(row.fuelExpectedLiters)})
                          {!isDriver && ` · ${formatTaka(row.fuelActualCost)}`}
                        </div>
                        <div style={{ fontWeight: 800, color: fuelColor }}>
                          {isDriver
                            ? formatSignedFuelLitersDiff(row.fuelLiterDiff)
                            : `${formatSignedFuelLitersDiff(row.fuelLiterDiff)} / ${formatSignedFuelCostDiff(row.fuelCostDiff)}`}
                        </div>
                      </>
                    )}
                  </td>
                  <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '4px 3px', lineHeight: 1.4, fontVariantNumeric: 'tabular-nums' }}>
                    <div style={{ fontWeight: 800, color: '#1e3a8a' }}>সিট: {toBengaliDigits(row.upBookedSeats)}</div>
                    {!isDriver && (
                      <>
                        <div style={{ fontWeight: 700, color: '#16a34a' }}>যাত্রী: {formatTaka(row.upSeatFare)}</div>
                        <div style={{ fontWeight: 700, color: '#1d4ed8' }}>মাল: {formatTaka(row.upCargoFare)}</div>
                      </>
                    )}
                  </td>
                  <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '4px 3px', lineHeight: 1.4, fontVariantNumeric: 'tabular-nums' }}>
                    <div style={{ fontWeight: 800, color: '#1e3a8a' }}>সিট: {toBengaliDigits(row.downBookedSeats)}</div>
                    {!isDriver && (
                      <>
                        <div style={{ fontWeight: 700, color: '#16a34a' }}>যাত্রী: {formatTaka(row.downSeatFare)}</div>
                        <div style={{ fontWeight: 700, color: '#1d4ed8' }}>মাল: {formatTaka(row.downCargoFare)}</div>
                      </>
                    )}
                  </td>
                  <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '4px 3px', lineHeight: 1.4, fontVariantNumeric: 'tabular-nums' }}>
                    <div style={{ fontWeight: 800, color: '#1e3a8a' }}>সিট: {toBengaliDigits(row.combinedSeats)}</div>
                    {!isDriver && (
                      <>
                        <div style={{ fontWeight: 700, color: '#16a34a' }}>যাত্রী: {formatTaka(row.combinedSeatFare)}</div>
                        <div style={{ fontWeight: 700, color: '#1d4ed8' }}>মাল: {formatTaka(row.combinedCargoFare)}</div>
                        <div style={{ fontWeight: 800, color: '#0f172a' }}>মোট: {formatTaka(row.combinedFare)}</div>
                      </>
                    )}
                  </td>
                  {!isDriver && (
                    <>
                      <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '4px 3px', lineHeight: 1.4, textAlign: 'right', fontWeight: 800, color: '#1d4ed8', fontVariantNumeric: 'tabular-nums' }}>
                        {formatTaka(row.totalVehicleRent)}
                      </td>
                      <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '4px 3px', lineHeight: 1.4, textAlign: 'right', fontWeight: 800, color: '#d97706', fontVariantNumeric: 'tabular-nums' }}>
                        {row.expense ? formatTaka(row.operationalExpense) : '-'}
                      </td>
                      <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '4px 3px', lineHeight: 1.4, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                        {row.totalOfficeCredit > 0 || row.officeExtraDebit > 0 ? (
                          <>
                            <div style={{ fontWeight: 800, color: row.officeAccountResult > 0 ? '#16a34a' : row.officeAccountResult < 0 ? '#dc2626' : '#0f172a' }}>
                              {formatSignedTaka(row.officeAccountResult)}
                            </div>
                            <div style={{ fontSize: '7.2px', color: '#16a34a', fontWeight: 700 }}>
                              জ: {formatTaka(row.totalOfficeCredit)}
                            </div>
                            <div style={{ fontSize: '7.2px', color: '#dc2626', fontWeight: 700 }}>
                              খ: {formatTaka(row.officeExtraDebit)}
                            </div>
                          </>
                        ) : (
                          <span style={{ color: '#64748b' }}>৳ ০</span>
                        )}
                      </td>
                      <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '4px 3px', lineHeight: 1.4, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                        <div style={{ fontWeight: 800, color: row.netBalance >= 0 ? '#16a34a' : '#dc2626' }}>
                          {formatTaka(row.netBalance)}
                        </div>
                        <div style={{ fontSize: '7.5px', fontWeight: 700, color: row.isComplete100 ? '#16a34a' : '#1e3a8a' }}>
                          {toBengaliDigits(row.completenessPercent)}%
                        </div>
                      </td>
                    </>
                  )}
                  <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '4px 3px', lineHeight: 1.4, fontVariantNumeric: 'tabular-nums' }}>
                    <div style={{ fontWeight: 700, color: '#1e3a8a' }}>
                      আপ: {row.upCheckerCounter !== null && row.upCheckerRoad !== null
                        ? `(${toBengaliDigits(row.upCheckerCounter)}+${toBengaliDigits(row.upCheckerRoad)}=${toBengaliDigits(row.upCheckerCounter + row.upCheckerRoad)})`
                        : '-'}
                    </div>
                    <div style={{ fontWeight: 700, color: '#1d4ed8' }}>
                      ডাঃ: {row.downCheckerCounter !== null && row.downCheckerRoad !== null
                        ? `(${toBengaliDigits(row.downCheckerCounter)}+${toBengaliDigits(row.downCheckerRoad)}=${toBengaliDigits(row.downCheckerCounter + row.downCheckerRoad)})`
                        : '-'}
                    </div>
                  </td>
                  <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '4px 3px', lineHeight: 1.4 }}>
                    <div style={{ fontWeight: 700, color: '#1e3a8a' }}>সুঃ {row.supervisorDisplay}</div>
                    <div style={{ color: '#334155' }}>ড্রাঃ {row.driverDisplay}</div>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr style={{ backgroundColor: '#e2e8f0', fontWeight: 800 }}>
              <td colSpan={3} style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '5px 4px', lineHeight: 1.4, textAlign: 'left' }}>
                মোট: {toBengaliDigits(filteredTotals.fullTrips)} রাউন্ড
                {!isDriver && ` (${toBengaliDigits(filteredTotals.complete100Count)} ১০০%)`}
              </td>
              <td colSpan={3} style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '5px 4px', lineHeight: 1.4, textAlign: 'right' }}>
                সর্বমোট
              </td>
              <td
                style={{
                  borderRight: '1px solid #475569',
                  borderBottom: '1px solid #475569',
                  padding: '5px 3px',
                  lineHeight: 1.4,
                  fontVariantNumeric: 'tabular-nums',
                  color:
                    filteredTotals.hasFuelData
                      ? getFuelDiffTone(filteredTotals.fuelLiterDiff, isDriver ? null : filteredTotals.fuelDiff) === 'MORE'
                        ? '#dc2626'
                        : getFuelDiffTone(filteredTotals.fuelLiterDiff, isDriver ? null : filteredTotals.fuelDiff) === 'LESS'
                        ? '#16a34a'
                        : '#1d4ed8'
                      : '#0f172a',
                }}
              >
                <div style={{ color: '#0f172a' }}>{toBengaliDigits(filteredTotals.distance)} কিমি</div>
                {filteredTotals.hasFuelData && (
                  <>
                    <div style={{ fontSize: '8px', color: '#334155' }}>
                      {toBengaliDigits(Math.round(filteredTotals.fuelActualLiters * 10) / 10)} লিঃ
                      {!isDriver && ` · ${formatTaka(filteredTotals.fuelActualCost)}`}
                    </div>
                    <div>
                      {isDriver
                        ? formatSignedFuelLitersDiff(filteredTotals.fuelLiterDiff)
                        : `${formatSignedFuelLitersDiff(filteredTotals.fuelLiterDiff)} / ${formatSignedFuelCostDiff(filteredTotals.fuelDiff)}`}
                    </div>
                  </>
                )}
              </td>
              <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '5px 3px', lineHeight: 1.4, fontVariantNumeric: 'tabular-nums' }}>
                <div style={{ color: '#1e3a8a' }}>সিট: {toBengaliDigits(filteredTotals.upSeats)}</div>
                {!isDriver && (
                  <>
                    <div style={{ color: '#16a34a' }}>যাত্রী: {formatTaka(filteredTotals.upSeatFare)}</div>
                    <div style={{ color: '#1d4ed8' }}>মাল: {formatTaka(filteredTotals.upCargoFare)}</div>
                  </>
                )}
              </td>
              <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '5px 3px', lineHeight: 1.4, fontVariantNumeric: 'tabular-nums' }}>
                <div style={{ color: '#1e3a8a' }}>সিট: {toBengaliDigits(filteredTotals.downSeats)}</div>
                {!isDriver && (
                  <>
                    <div style={{ color: '#16a34a' }}>যাত্রী: {formatTaka(filteredTotals.downSeatFare)}</div>
                    <div style={{ color: '#1d4ed8' }}>মাল: {formatTaka(filteredTotals.downCargoFare)}</div>
                  </>
                )}
              </td>
              <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '5px 3px', lineHeight: 1.4, fontVariantNumeric: 'tabular-nums' }}>
                <div style={{ color: '#1e3a8a' }}>সিট: {toBengaliDigits(filteredTotals.totalSeats)}</div>
                {!isDriver && (
                  <>
                    <div style={{ color: '#16a34a' }}>যাত্রী: {formatTaka(filteredTotals.totalSeatFare)}</div>
                    <div style={{ color: '#1d4ed8' }}>মাল: {formatTaka(filteredTotals.totalCargoFare)}</div>
                    <div style={{ color: '#0f172a' }}>মোট: {formatTaka(filteredTotals.totalFare)}</div>
                  </>
                )}
              </td>
              {!isDriver && (
                <>
                  <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '5px 3px', lineHeight: 1.4, textAlign: 'right', color: '#1d4ed8', fontVariantNumeric: 'tabular-nums' }}>
                    {formatTaka(filteredTotals.totalVehicleRent)}
                  </td>
                  <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '5px 3px', lineHeight: 1.4, textAlign: 'right', color: '#d97706', fontVariantNumeric: 'tabular-nums' }}>
                    {formatTaka(filteredTotals.operationalExpense)}
                  </td>
                  <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '5px 3px', lineHeight: 1.4, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                    <div style={{ color: filteredTotals.officeAccountResult > 0 ? '#16a34a' : filteredTotals.officeAccountResult < 0 ? '#dc2626' : '#0f172a' }}>
                      {formatSignedTaka(filteredTotals.officeAccountResult)}
                    </div>
                    <div style={{ fontSize: '7.2px', color: '#334155' }}>
                      জ {formatTaka(filteredTotals.totalOfficeCredit)} / খ {formatTaka(filteredTotals.officeExtraDebit)}
                    </div>
                  </td>
                  <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '5px 3px', lineHeight: 1.4, textAlign: 'right', color: filteredTotals.netBalance >= 0 ? '#16a34a' : '#dc2626', fontVariantNumeric: 'tabular-nums' }}>
                    <div>{formatTaka(filteredTotals.netBalance)}</div>
                    <div style={{ fontSize: '7.5px', color: '#334155' }}>ব্যয় {formatTaka(filteredTotals.totalExpense)}</div>
                  </td>
                </>
              )}
              <td colSpan={2} style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '5px 3px', lineHeight: 1.4, textAlign: 'center' }}>
                {isDriver ? 'ট্রিপ ও ফুয়েল লগ' : 'অডিট সম্পন্ন'}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* 100% Complete Trip & Expense Editor Modal */}
      {!isDriver && (
        <CompleteTripModal
          isOpen={Boolean(selectedTripTarget)}
          onClose={() => setSelectedTripTarget(null)}
          target={selectedTripTarget}
          companyName={user?.company?.name || 'কাউন্টার টিকেটিং'}
          canEditExpenses={canEditExpenses}
          onSaved={fetchData}
        />
      )}

      {/* Owner WhatsApp Modal */}
      {!isDriver && (
        <OwnerWhatsAppModal
          isOpen={showWhatsAppModal}
          onClose={() => setShowWhatsAppModal(false)}
          companyName={user?.company?.name || 'কাউন্টার টিকেটিং'}
          reportTitle="ডাটাবেইজ ও ফুয়েল +/- মূল্য রিপোর্ট"
          dateLabel={formatBengaliDate(date)}
          items={whatsappOwnerItems}
          printableElementId="printable-database-report"
          printableOrientation="landscape"
          printablePaperFormat={printPaperSize === 'legal-landscape' ? 'legal' : 'a4'}
        />
      )}

      {/* AI Insights Modal */}
      {!isDriver && showAiModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 print:hidden">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-xl w-full shadow-2xl border border-slate-200 flex flex-col max-h-[90dvh] overflow-hidden">
            <div className="shrink-0 px-4 py-3 bg-[#1d4ed8] text-white flex items-center justify-between">
              <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#bfdbfe]" />
                <span>এআই দৈনিক বিশ্লেষণ ও ইনসাইটস</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowAiModal(false)}
                className="p-1.5 text-[#dbeafe] hover:text-white hover:bg-white/15 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain p-4">
              {aiLoading ? (
                <div className="py-12 text-center text-xs text-slate-600 flex items-center justify-center gap-2">
                  <RefreshCw className="w-4 h-4 animate-spin text-[#1d4ed8]" />
                  এআই বিশ্লেষণ প্রস্তুত হচ্ছে...
                </div>
              ) : (
                <div className="p-4 bg-[#f8fafc] rounded-xl border border-slate-200 text-xs text-slate-800 leading-relaxed whitespace-pre-line font-medium">
                  {aiReport}
                </div>
              )}
            </div>

            <div className="shrink-0 px-4 py-3 bg-[#f8fafc] border-t border-slate-200 flex justify-end pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <button
                type="button"
                onClick={() => setShowAiModal(false)}
                className="px-5 py-2 min-h-[44px] bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                বন্ধ করুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
