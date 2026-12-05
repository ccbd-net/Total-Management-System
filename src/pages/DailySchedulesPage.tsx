import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
import { api } from '../services/api.ts';
import type { Schedule, Vehicle, RouteItem, Driver } from '../types/index.ts';
import { useDataSync } from '../hooks/useDataSync.ts';
import {
  formatTaka,
  toBengaliDigits,
  getTodayDhakaDate,
  formatBengaliDate,
  formatTime12Hour,
} from '../utils/formatters.ts';
import {
  groupSchedulesByRouteNumber,
  sortRoutesByNumber,
  resolveRouteNumber,
  parseDepartureTimeToMinutes,
  formatCompactRouteDisplay,
  stripRouteNumberPrefix,
  getDownTripProximityRankMap,
  getRouteShadeStyle,
  getProximityMarkingStyle,
  countTransportTrips,
  roundTripUnits,
  normalizeSortableDate,
  compareSchedulesChronological,
} from '../utils/routeSort.ts';
import { sortVehiclesAscending, sortSupervisorsBengali } from '../utils/sortUtils.ts';
import { downloadDailyTripsPDF, printElementById } from '../utils/pdfGenerator.ts';
import { DigitalClockPicker } from '../components/DigitalClockPicker.tsx';
import { ForwardUpTripsModal } from '../components/ForwardUpTripsModal.tsx';
import { OwnerWhatsAppModal } from '../components/OwnerWhatsAppModal.tsx';
import { PurgeTripsModal } from '../components/PurgeTripsModal.tsx';
import { DateInput } from '../components/DateInput.tsx';
import { normalizeRegNo, type OwnerReportSummaryItem } from '../utils/whatsapp.ts';
import { getEffectiveSeatCapacity } from '../utils/seatPlan.ts';
import {
  WeeklyScheduleTimeline,
  getWeekStartSaturday,
  addDaysToDateStr,
} from '../components/WeeklyScheduleTimeline.tsx';
import {
  CalendarDays,
  Calendar,
  Bus,
  Clock,
  User,
  Phone,
  Armchair,
  Edit3,
  Moon,
  CheckCircle,
  RefreshCw,
  Search,
  ArrowRight,
  Trash2,
  Printer,
  FileSpreadsheet,
  Download,
  Filter,
  Layers,
  ArrowUpDown,
  TrendingUp,
  Forward,
  MessageCircle,
  AlertTriangle,
  X,
  ChevronDown,
  ChevronRight,
  ArrowUpCircle,
  ArrowDownCircle,
} from 'lucide-react';

export type DailySchedulesSubTab = 'all' | 'up' | 'down';

export const DailySchedulesPage: React.FC<{
  subTab?: DailySchedulesSubTab;
  onSubTabChange?: (subTab: DailySchedulesSubTab) => void;
  onSelectTripForBooking?: (tripId: string, direction?: 'UP' | 'DOWN') => void;
}> = ({ subTab = 'all', onSubTabChange, onSelectTripForBooking }) => {
  const { user, isMasterAdmin, isModerator, isAdvisor, canManageTrips } = useAuth();
  const canBookSeats = !isAdvisor;

  // Filter States
  const [dateMode, setDateMode] = useState<'single' | 'range'>('single');
  const [date, setDate] = useState<string>(getTodayDhakaDate());
  const [startDate, setStartDate] = useState<string>(getTodayDhakaDate());
  const [endDate, setEndDate] = useState<string>(getTodayDhakaDate());
  const [directionTab, setDirectionTab] = useState<'ALL' | 'PENDING_RETURN' | 'UP' | 'DOWN'>('ALL');
  const [downViewFilter, setDownViewFilter] = useState<'BOTH' | 'PENDING_ONLY' | 'DOWN_ONLY'>('BOTH');
  const [selectedVehicle, setSelectedVehicle] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [displayMode, setDisplayMode] = useState<'excel' | 'cards' | 'weekly'>('excel');
  const [weekStartDate, setWeekStartDate] = useState<string>(() => getWeekStartSaturday(getTodayDhakaDate()));
  // Collapsible UP Route Drawers (all hidden/closed by default on 'আপ ট্রিপ শিডিউল')
  const [expandedUpRoutes, setExpandedUpRoutes] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (subTab === 'up') {
      setExpandedUpRoutes({});
    }
  }, [subTab]);

  // Data States
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [actionSuccessMsg, setActionSuccessMsg] = useState<string>('');
  const [actionErrorMsg, setActionErrorMsg] = useState<string>('');

  // Single-Trip Delete Confirmation Modal State (avoids blocked window.confirm in iframe/PWA)
  const [deleteTargetSchedule, setDeleteTargetSchedule] = useState<Schedule | null>(null);
  const [deleteWithBookings, setDeleteWithBookings] = useState<boolean>(false);
  const [deletingTrip, setDeletingTrip] = useState<boolean>(false);
  const [deleteModalError, setDeleteModalError] = useState<string>('');

  // Bulk Date-Cutoff Purge Modal State
  const [showPurgeModal, setShowPurgeModal] = useState<boolean>(false);

  // Edit Schedule Modal State
  const [editingSchedule, setEditingSchedule] = useState<Schedule | null>(null);
  const [editVehicleId, setEditVehicleId] = useState<string>('');
  const [editDriver, setEditDriver] = useState<string>('');
  const [editTime, setEditTime] = useState<string>('07:00 AM');
  const [editRouteId, setEditRouteId] = useState<string>('');
  const [editSupervisor, setEditSupervisor] = useState<string>('');
  const [editSupervisorPhone, setEditSupervisorPhone] = useState<string>('');
  const [editFare, setEditFare] = useState<number>(550);
  const [editReason, setEditReason] = useState<string>('');
  const [editError, setEditError] = useState<string>('');

  // Return Trip (ফিরতি ট্রিপ) Quick Modal State
  const [returnModalTrip, setReturnModalTrip] = useState<Schedule | null>(null);
  const [returnDate, setReturnDate] = useState<string>(getTodayDhakaDate());
  const [returnTime, setReturnTime] = useState<string>('08:30 PM');
  const [returnRouteId, setReturnRouteId] = useState<string>('');
  const [returnSupervisor, setReturnSupervisor] = useState<string>('');
  const [returnDriver, setReturnDriver] = useState<string>('');
  const [returnFare, setReturnFare] = useState<number>(550);
  const [creatingReturn, setCreatingReturn] = useState<boolean>(false);

  // Print / PDF Report Modal
  const [showReportModal, setShowReportModal] = useState<boolean>(false);
  // Forward Yesterday's UP Trips Modal
  const [showForwardModal, setShowForwardModal] = useState<boolean>(false);
  // Owner WhatsApp Modal
  const [showWhatsAppModal, setShowWhatsAppModal] = useState<boolean>(false);

  // Load vehicles, routes, supervisors and drivers list
  const [supervisorsList, setSupervisorsList] = useState<{ id: string; name: string }[]>([]);
  const [driversList, setDriversList] = useState<Driver[]>([]);
  const [routesList, setRoutesList] = useState<RouteItem[]>([]);

  const fetchPrereqs = useCallback(async () => {
    try {
      const [vList, sRes, rRes, dRes] = await Promise.all([
        api.getVehicles(),
        api.getSupervisors(),
        api.getRoutes(),
        api.getDrivers(),
      ]);
      setVehicles(sortVehiclesAscending(vList.vehicles || []));
      setSupervisorsList(sortSupervisorsBengali(sRes.supervisors || []));
      setRoutesList(sortRoutesByNumber(rRes.routes || []));
      setDriversList(dRes.drivers || []);
    } catch (err) {
      console.error('Failed to load vehicles, routes or supervisors:', err);
    }
  }, []);

  useEffect(() => {
    fetchPrereqs();
  }, [fetchPrereqs]);

  // Fetch schedules with flexible filters
  const fetchSchedules = async () => {
    setLoading(true);
    try {
      const params: any = {};
      if (displayMode === 'weekly') {
        params.startDate = weekStartDate;
        params.endDate = addDaysToDateStr(weekStartDate, 6);
      } else if (dateMode === 'single') {
        params.date = date;
      } else {
        params.startDate = startDate;
      }
      if (displayMode !== 'weekly' && dateMode === 'range' && endDate) {
        params.endDate = endDate;
      }
      if (subTab === 'up') {
        params.direction = 'UP';
      } else if (subTab === 'all' && (directionTab === 'UP' || directionTab === 'DOWN')) {
        params.direction = directionTab;
      }
      if (selectedVehicle !== 'ALL') {
        params.vehicleRegNo = selectedVehicle;
      }

      const res = await api.getSchedules(params);
      setSchedules(res.schedules);
    } catch (err) {
      console.error('Failed to load daily schedules:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSchedules();
  }, [subTab, displayMode, weekStartDate, dateMode, date, startDate, endDate, directionTab, selectedVehicle]);

  // Real-time synchronization across pages and tabs
  useDataSync(
    useCallback(() => {
      fetchSchedules();
      fetchPrereqs();
    }, [subTab, displayMode, weekStartDate, dateMode, date, startDate, endDate, directionTab, selectedVehicle, fetchPrereqs])
  );

  // Quick / Drag-and-drop reassignment handler for Weekly Timeline
  const handleReassignTrip = async (
    scheduleId: string,
    updates: {
      date?: string;
      vehicleId?: string;
      departureTime?: string;
      supervisor?: string;
      fare?: number;
      updateReason?: string;
    }
  ) => {
    try {
      const res = await api.updateSchedule(scheduleId, updates);
      if (res.success && res.schedule) {
        setActionSuccessMsg(
          `সফল! ট্রিপ ${res.schedule.tripNo} (${res.schedule.vehicleRegNo}, তারিখ: ${formatBengaliDate(res.schedule.date)}, সময়: ${formatTime12Hour(res.schedule.departureTime)}) সফলভাবে পুনর্বিন্যাস করা হয়েছে।`
        );
      }
      await fetchSchedules();
    } catch (err: any) {
      setActionErrorMsg(err.message || 'ট্রিপ পুনর্বিন্যাস করতে সমস্যা হয়েছে।');
    }
  };

  const handleOpenReturnModal = (trip: Schedule) => {
    if (!canManageTrips) return;
    setReturnModalTrip(trip);
    let defaultReturnDate = trip.date || getTodayDhakaDate();
    if (trip.isNightHold) {
      if (trip.nightHoldNextDate) {
        defaultReturnDate = trip.nightHoldNextDate;
      } else {
        try {
          const d = new Date(trip.date);
          d.setDate(d.getDate() + 1);
          defaultReturnDate = d.toISOString().split('T')[0];
        } catch {}
      }
    }
    setReturnDate(defaultReturnDate);
    setReturnTime('08:30 PM');
    setReturnSupervisor(trip.supervisor || '');
    setReturnDriver(trip.driver || '');

    // Pick best matching DOWN route (prefer same route number if present, otherwise first active DOWN route)
    const activeDownRoutes = sortRoutesByNumber(
      routesList.filter((r) => r.status === 'active' && r.direction === 'DOWN')
    );
    const upNum = resolveRouteNumber(trip.routeNumber, trip.routeName);
    const matchingNumberRoute =
      upNum !== Number.MAX_SAFE_INTEGER
        ? activeDownRoutes.find((r) => resolveRouteNumber(r.routeNumber, r.name) === upNum)
        : undefined;
    const defaultRoute = matchingNumberRoute || activeDownRoutes[0] || routesList.find((r) => r.status === 'active');

    setReturnRouteId(defaultRoute?.id || '');
    setReturnFare(0);
    setActionSuccessMsg('');
  };

  const handleCreateReturnTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnModalTrip) return;
    setCreatingReturn(true);
    setActionSuccessMsg('');

    try {
      const res = await api.createSchedule({
        date: returnDate,
        departureTime: returnTime,
        vehicleId: returnModalTrip.vehicleId || '',
        routeId: returnRouteId || undefined,
        direction: 'DOWN',
        supervisor: returnSupervisor || returnModalTrip.supervisor,
        driver: returnDriver || returnModalTrip.driver || undefined,
        fare: returnFare || undefined,
        linkedTripId: returnModalTrip.id,
      });

      setActionSuccessMsg(
        `সফল! গাড়ি: ${returnModalTrip.vehicleRegNo} এর ফিরতি ট্রিপ (${res.schedule.tripNo}, রুট: ${res.schedule.routeName}) তৈরি হয়েছে। আপ ও ডাউন মিলে ১টি পূর্ণাঙ্গ ট্রিপ সম্পন্ন।`
      );
      setReturnModalTrip(null);
      await fetchSchedules();
      if (onSelectTripForBooking) {
        onSelectTripForBooking(res.schedule.id, 'DOWN');
      }
    } catch (err: any) {
      setActionErrorMsg(err.message || 'ফিরতি ট্রিপ তৈরিতে সমস্যা হয়েছে।');
    } finally {
      setCreatingReturn(false);
    }
  };

  // Open Edit Modal
  const handleOpenEdit = (sch: Schedule) => {
    setEditingSchedule(sch);
    setEditVehicleId(sch.vehicleId || '');
    setEditDriver(sch.driver || '');
    setEditTime(sch.departureTime || '07:00 AM');
    setEditRouteId(sch.routeId || '');
    setEditSupervisor(sch.supervisor || '');
    setEditSupervisorPhone(sch.supervisorPhone || '');
    setEditFare(sch.fare || 0);
    setEditReason(sch.lastTripUpdateReason || '');
    setEditError('');
  };

  // Save Edit
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSchedule) return;
    setEditError('');

    try {
      const res = await api.updateSchedule(editingSchedule.id, {
        vehicleId: editVehicleId,
        driver: editDriver,
        departureTime: editTime,
        routeId: editRouteId || undefined,
        supervisor: editSupervisor,
        supervisorPhone: editSupervisorPhone,
        fare: editFare,
        updateReason: editReason || 'সময়ানুবর্তিতা বা অপারেশনাল কারণে পরিবর্তন',
      });
      if (res?.schedule) {
        setActionSuccessMsg(
          `সফল! ট্রিপ ${res.schedule.tripNo} (${res.schedule.vehicleRegNo}) এর তথ্য আপডেট করা হয়েছে।`
        );
      }
      setEditingSchedule(null);
      await fetchSchedules();
    } catch (err: any) {
      setEditError(err.message || 'আপডেট ব্যর্থ হয়েছে');
    }
  };

  // Open In-App Delete Confirmation Modal
  const handleDeleteTrip = (sch: Schedule) => {
    setDeleteTargetSchedule(sch);
    setDeleteWithBookings((sch.totalBookedSeats || 0) > 0);
    setDeleteModalError('');
  };

  const handleConfirmDeleteTrip = async () => {
    if (!deleteTargetSchedule) return;
    setDeletingTrip(true);
    setDeleteModalError('');
    setActionErrorMsg('');
    try {
      const res = await api.deleteSchedule(deleteTargetSchedule.id, deleteWithBookings);
      setActionSuccessMsg(
        `ট্রিপ "${deleteTargetSchedule.tripNo}" (${deleteTargetSchedule.vehicleRegNo}) সফলভাবে মুছে ফেলা হয়েছে${res.removedBookingsCount ? ` (সংযুক্ত ${toBengaliDigits(res.removedBookingsCount)}টি বুকিংসহ)` : ''}।`
      );
      setDeleteTargetSchedule(null);
      await fetchSchedules();
    } catch (err: any) {
      setDeleteModalError(err.message || 'ট্রিপ মোছা যায়নি।');
    } finally {
      setDeletingTrip(false);
    }
  };

  // Pending Return Trips: Strictly sorted by Date ASC (yesterday's night-hold first) -> Departure Time ASC (AM to PM)
  const allPendingReturnTrips = useMemo(
    () =>
      schedules
        .filter(
          (s) =>
            s.direction === 'UP' &&
            !s.returnTripCreated &&
            !s.reconciled &&
            s.status !== 'cancelled'
        )
        .sort(compareSchedulesChronological),
    [schedules]
  );

  const pendingReturnTrips = useMemo(
    () =>
      allPendingReturnTrips.filter((s) => {
        if (selectedVehicle !== 'ALL' && s.vehicleRegNo !== selectedVehicle) return false;
        if (!searchTerm.trim()) return true;
        const term = searchTerm.toLowerCase();
        return (
          s.tripNo.toLowerCase().includes(term) ||
          s.vehicleRegNo.toLowerCase().includes(term) ||
          (s.supervisor || '').toLowerCase().includes(term) ||
          (s.routeName || '').toLowerCase().includes(term) ||
          (s.vehicleOwnerName && s.vehicleOwnerName.toLowerCase().includes(term))
        );
      }),
    [allPendingReturnTrips, selectedVehicle, searchTerm]
  );

  const activeReferenceDate = useMemo(
    () => normalizeSortableDate(dateMode === 'single' ? date : endDate || startDate),
    [dateMode, date, startDate, endDate]
  );

  const isChronologicalActiveView =
    subTab === 'down' || directionTab === 'DOWN' || directionTab === 'PENDING_RETURN';

  // Client-side search filtering + view-appropriate sorting
  const filtered = schedules
    .filter((s) => {
      if (selectedVehicle !== 'ALL' && s.vehicleRegNo !== selectedVehicle) {
        return false;
      }
      if (subTab === 'up') {
        if (s.direction !== 'UP') return false;
      } else if (subTab === 'down') {
        if (downViewFilter === 'PENDING_ONLY') {
          if (!(s.direction === 'UP' && !s.returnTripCreated && !s.reconciled && s.status !== 'cancelled')) {
            return false;
          }
        } else {
          if (s.direction !== 'DOWN') return false;
        }
      } else {
        if (directionTab === 'UP' && s.direction !== 'UP') return false;
        if (directionTab === 'DOWN' && s.direction !== 'DOWN') return false;
        if (directionTab === 'PENDING_RETURN' && !(s.direction === 'UP' && !s.returnTripCreated && !s.reconciled)) return false;
      }

      if (!searchTerm.trim()) return true;
      const term = searchTerm.toLowerCase();
      return (
        s.tripNo.toLowerCase().includes(term) ||
        s.vehicleRegNo.toLowerCase().includes(term) ||
        s.supervisor.toLowerCase().includes(term) ||
        s.routeName.toLowerCase().includes(term) ||
        (s.vehicleOwnerName && s.vehicleOwnerName.toLowerCase().includes(term))
      );
    })
    .sort((a, b) => {
      if (isChronologicalActiveView) {
        return compareSchedulesChronological(a, b);
      }
      const rA = resolveRouteNumber(a.routeNumber, a.routeName);
      const rB = resolveRouteNumber(b.routeNumber, b.routeName);
      if (rA !== rB) return rA - rB;
      return compareSchedulesChronological(a, b);
    });

  // Backward-compatible schedule fare breakdown helper (Seat Fare + Cargo Fare = Total)
  const getScheduleFares = (s: Schedule) => {
    const cargoCol = Math.max(0, Number(s.totalCargoCollection) || 0);
    const totalCol =
      s.totalCollection !== undefined && s.totalCollection !== null
        ? Math.max(0, Number(s.totalCollection) || 0)
        : (s.totalBookedSeats || 0) * (s.fare || 0);
    const seatCol =
      s.totalSeatCollection !== undefined && s.totalSeatCollection !== null
        ? Math.max(0, Number(s.totalSeatCollection) || 0)
        : Math.max(0, totalCol - cargoCol);
    return { seatCol, cargoCol, totalCol: seatCol + cargoCol };
  };

  // Calculate Metrics
  const upTrips = filtered.filter((s) => s.direction === 'UP');
  const downTrips = filtered.filter((s) => s.direction === 'DOWN');

  // Completed paired round trips (আপ + ডাউন মিলে ১টি পূর্ণাঙ্গ ট্রিপ)
  const pairedRoundTrips = filtered.filter((s) => s.direction === 'UP' && s.returnTripCreated).length;

  // Unique vehicle count for UP and DOWN
  const uniqueUpVehicles = new Set(upTrips.map((s) => s.vehicleRegNo)).size;
  const uniqueDownVehicles = new Set(downTrips.map((s) => s.vehicleRegNo)).size;
  const totalUniqueVehicles = new Set(filtered.map((s) => s.vehicleRegNo)).size;

  const totalBookedSeats = filtered.reduce((acc, s) => acc + (s.totalBookedSeats || 0), 0);
  const totalCapacity = filtered.reduce((acc, s) => acc + (s.seatCapacity || 40), 0);
  const totalSeatRevenue = filtered.reduce((acc, s) => acc + getScheduleFares(s).seatCol, 0);
  const totalCargoRevenue = filtered.reduce((acc, s) => acc + getScheduleFares(s).cargoCol, 0);
  const totalRevenue = totalSeatRevenue + totalCargoRevenue;

  // Group by vehicle for summary reporting
  const vehicleStatsMap: Record<
    string,
    {
      regNo: string;
      ownerName?: string;
      upTrips: number;
      downTrips: number;
      roundTrips: number;
      totalTrips: number;
      bookedSeats: number;
    }
  > = {};

  filtered.forEach((s) => {
    if (!vehicleStatsMap[s.vehicleRegNo]) {
      vehicleStatsMap[s.vehicleRegNo] = {
        regNo: s.vehicleRegNo,
        ownerName: s.vehicleOwnerName,
        upTrips: 0,
        downTrips: 0,
        roundTrips: 0,
        totalTrips: 0,
        bookedSeats: 0,
      };
    }
    if (s.direction === 'UP') {
      vehicleStatsMap[s.vehicleRegNo].upTrips += 1;
    } else {
      vehicleStatsMap[s.vehicleRegNo].downTrips += 1;
    }
    const ups = vehicleStatsMap[s.vehicleRegNo].upTrips;
    const downs = vehicleStatsMap[s.vehicleRegNo].downTrips;
    const tripUnits = Math.min(ups, downs) + Math.abs(ups - downs) * 0.5;
    vehicleStatsMap[s.vehicleRegNo].roundTrips = roundTripUnits(tripUnits);
    vehicleStatsMap[s.vehicleRegNo].totalTrips = roundTripUnits(tripUnits);
    vehicleStatsMap[s.vehicleRegNo].bookedSeats += s.totalBookedSeats || 0;
  });

  const vehicleStatsList = Object.values(vehicleStatsMap);

  // Group UP trips by Route Number (1, 2, 3...) and sort DOWN trips strictly chronologically (Date ASC -> AM to PM)
  type RouteTripGroup = ReturnType<typeof groupSchedulesByRouteNumber>[number];
  const upRouteGroups = groupSchedulesByRouteNumber(upTrips);
  const sortedDownTrips = useMemo(
    () => [...downTrips].sort(compareSchedulesChronological),
    [downTrips]
  );
  const downProximityMap = useMemo(() => getDownTripProximityRankMap(downTrips), [downTrips]);

  const toggleUpRouteDrawer = (drawerKey: string) => {
    setExpandedUpRoutes((prev) => ({
      ...prev,
      [drawerKey]: !prev[drawerKey],
    }));
  };

  const setAllUpRoutesDrawer = (open: boolean) => {
    if (!open) {
      setExpandedUpRoutes({});
      return;
    }
    const next: Record<string, boolean> = {};
    upRouteGroups.forEach((g) => {
      next[`${g.routeNumber}__${g.routeName}`] = true;
    });
    setExpandedUpRoutes(next);
  };

  // Export CSV (Excel)
  const handleExportCSV = () => {
    const headers = [
      'তারিখ',
      'ট্রিপ নং',
      'দিক (Direction)',
      'ট্রিপ ক্রম (Sequence)',
      'ছাড়ার সময়',
      'গাড়ি নম্বর',
      'মালিকের নাম',
      'রুট',
      'সুপারভাইজার',
      'মোবাইল',
      'বুকড সিট',
      'মোট সিট',
      'টিকিট হার (৳)',
      'সিট ভাড়া আদায় (৳)',
      'মালের ভাড়া (৳)',
      'মোট টাকা (৳)',
      'স্ট্যাটাস',
    ];

    const rows = filtered.map((s) => {
      const fares = getScheduleFares(s);
      return [
        formatBengaliDate(s.date),
        s.tripNo,
        s.direction === 'UP' ? 'আপ ট্রিপ' : 'ডাউন ট্রিপ',
        s.tripSequenceLabel || '১ম ট্রিপ',
        formatTime12Hour(s.departureTime),
        s.vehicleRegNo,
        s.vehicleOwnerName || 'সাধারণ',
        stripRouteNumberPrefix(s.routeName),
        s.supervisor,
        s.supervisorPhone || '',
        s.totalBookedSeats || 0,
        s.seatCapacity || 40,
        s.fare,
        fares.seatCol,
        fares.cargoCol,
        fares.totalCol,
        s.status || 'scheduled',
      ];
    });

    const csvContent =
      'data:text/csv;charset=utf-8,\uFEFF' +
      [headers.join(','), ...rows.map((e) => e.map((val) => `"${val}"`).join(','))].join('\n');

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute(
      'download',
      `trip_report_${dateMode === 'single' ? date : `${startDate}_to_${endDate}`}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const whatsappOwnerItems = useMemo<OwnerReportSummaryItem[]>(() => {
    const vehicleById = new Map<string, Vehicle>();
    const vehicleByReg = new Map<string, Vehicle>();
    vehicles.forEach((v) => {
      vehicleById.set(v.id, v);
      const norm = normalizeRegNo(v.regNo);
      if (norm) vehicleByReg.set(norm, v);
    });

    const map = new Map<string, OwnerReportSummaryItem & { _vehiclesSet: Set<string> }>();
    filtered.forEach((s) => {
      if (s.status === 'cancelled') return;
      const v = vehicleById.get(s.vehicleId) || vehicleByReg.get(normalizeRegNo(s.vehicleRegNo));
      const ownerName = (s.vehicleOwnerName || v?.ownerName || 'সাধারণ').trim();
      const ownerPhone = v?.ownerPhone || '';
      const fares = getScheduleFares(s);

      if (!map.has(ownerName)) {
        map.set(ownerName, {
          ownerName,
          ownerPhone,
          vehicles: [],
          tripCount: 0,
          bookedSeats: 0,
          seatFare: 0,
          cargoFare: 0,
          totalFare: 0,
          customLines: [],
          _vehiclesSet: new Set<string>(),
        });
      }

      const entry = map.get(ownerName)!;
      if (!entry.ownerPhone && ownerPhone) entry.ownerPhone = ownerPhone;
      if (s.vehicleRegNo) entry._vehiclesSet.add(s.vehicleRegNo);
      entry.tripCount = roundTripUnits(entry.tripCount + 0.5);
      entry.bookedSeats = (entry.bookedSeats || 0) + (s.totalBookedSeats || 0);
      entry.seatFare = (entry.seatFare || 0) + fares.seatCol;
      entry.cargoFare = (entry.cargoFare || 0) + fares.cargoCol;
      entry.totalFare += fares.totalCol;
      entry.customLines?.push(
        `${s.direction === 'UP' ? 'আপ' : 'ডাউন'} (${formatTime12Hour(s.departureTime)}) • ${s.vehicleRegNo} • ${stripRouteNumberPrefix(s.routeName)} • ${formatTaka(fares.totalCol)}`
      );
    });

    return Array.from(map.values()).map(({ _vehiclesSet, ...rest }) => ({
      ...rest,
      vehicles: Array.from(_vehiclesSet),
    }));
  }, [filtered, vehicles]);

  const handlePrint = () => {
    printElementById(
      'printable-trip-report',
      `দৈনিক ট্রিপ রিপোর্ট — ${dateMode === 'single' ? formatBengaliDate(date) : `${formatBengaliDate(startDate)} হতে ${formatBengaliDate(endDate)}`}`,
      'A4-landscape'
    );
  };

  const renderPrintableTripReport = () => {
    const cellStyle: React.CSSProperties = {
      borderRight: '1px solid #475569',
      borderBottom: '1px solid #475569',
      padding: '7px 5px',
      lineHeight: 1.6,
      verticalAlign: 'middle',
      wordBreak: 'normal',
      overflowWrap: 'break-word',
    };
    const thStyle: React.CSSProperties = {
      ...cellStyle,
      padding: '8px 5px',
      lineHeight: 1.5,
      fontWeight: 800,
      backgroundColor: '#e2e8f0',
      color: '#0f172a',
    };
    const tableStyle: React.CSSProperties = {
      width: '100%',
      borderCollapse: 'separate',
      borderSpacing: 0,
      borderTop: '1px solid #475569',
      borderLeft: '1px solid #475569',
      fontSize: '10px',
      lineHeight: 1.6,
      backgroundColor: '#ffffff',
      color: '#0f172a',
    };
    const dateRangeTitle =
      dateMode === 'single'
        ? `তারিখ: ${formatBengaliDate(date)}`
        : `তারিখ রেঞ্জ: ${formatBengaliDate(startDate)} হতে ${formatBengaliDate(endDate)}`;

    const renderDirectionRouteTable = (
      title: string,
      titleColor: string,
      groups: RouteTripGroup[],
      prefix: string
    ) =>
      groups.length > 0 && (
        <div style={{ marginTop: '12px' }}>
          <div style={{ fontSize: '11.5px', fontWeight: 800, color: titleColor, marginBottom: '6px' }}>
            {title}
          </div>
          {groups.map((rg) => (
            <div key={`${prefix}-${rg.routeNumber}-${rg.routeName}`} style={{ marginBottom: '10px' }}>
              <div
                style={{
                  fontSize: '10.5px',
                  fontWeight: 800,
                  color: '#0f172a',
                  backgroundColor: '#f1f5f9',
                  padding: '6px 8px',
                  borderTop: '1px solid #475569',
                  borderLeft: '1px solid #475569',
                  borderRight: '1px solid #475569',
                  lineHeight: 1.5,
                }}
              >
                {toBengaliDigits(rg.routeNumber)} নং রুট : {stripRouteNumberPrefix(rg.routeName)} (মোট {toBengaliDigits(countTransportTrips(rg.trips).trips)} ট্রিপ / {toBengaliDigits(rg.trips.length)} সিঙ্গেল)
              </div>
              <table className="report-table recon-compact-table" style={{ ...tableStyle, tableLayout: 'fixed' }}>
                <colgroup>
                  <col style={{ width: '4.5%' }} />
                  <col style={{ width: '10%' }} />
                  <col style={{ width: '8.5%' }} />
                  <col style={{ width: '10%' }} />
                  <col style={{ width: '10%' }} />
                  <col style={{ width: '11%' }} />
                  <col style={{ width: '11%' }} />
                  <col style={{ width: '7.5%' }} />
                  <col style={{ width: '9%' }} />
                  <col style={{ width: '9%' }} />
                  <col style={{ width: '9.5%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th style={thStyle}>ক্র.</th>
                    <th style={{ ...thStyle, textAlign: 'left' }}>ট্রিপ নং</th>
                    <th style={thStyle}>ছাড়ার সময়</th>
                    <th style={{ ...thStyle, textAlign: 'left' }}>গাড়ি নম্বর</th>
                    <th style={{ ...thStyle, textAlign: 'left' }}>মালিক</th>
                    <th style={{ ...thStyle, textAlign: 'left' }}>সুপারভাইজার</th>
                    <th style={{ ...thStyle, textAlign: 'left' }}>ড্রাইভার</th>
                    <th style={thStyle}>সিট</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>সিট ভাড়া</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>মালের ভাড়া</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>মোট টাকা</th>
                  </tr>
                </thead>
                <tbody>
                  {rg.trips.map((s, idx) => {
                    const fares = getScheduleFares(s);
                    return (
                      <tr key={s.id} style={{ backgroundColor: idx % 2 === 1 ? '#f8fafc' : '#ffffff', color: '#0f172a' }}>
                        <td style={{ ...cellStyle, textAlign: 'center', fontWeight: 700, color: '#0f172a' }}>
                          {toBengaliDigits(s.serialInRoute)}
                        </td>
                        <td style={{ ...cellStyle, fontWeight: 800, color: '#0f172a' }}>{s.tripNo}</td>
                        <td style={{ ...cellStyle, textAlign: 'center', fontWeight: 700, color: '#0f172a' }}>{formatTime12Hour(s.departureTime)}</td>
                        <td style={{ ...cellStyle, fontWeight: 700, color: '#0f172a' }}>{s.vehicleRegNo}</td>
                        <td style={{ ...cellStyle, color: '#0f172a' }}>{s.vehicleOwnerName || 'সাধারণ'}</td>
                        <td style={{ ...cellStyle, color: '#0f172a' }}>{s.supervisor || '-'}</td>
                        <td style={{ ...cellStyle, color: '#0f172a' }}>{s.driver || '-'}</td>
                        <td style={{ ...cellStyle, textAlign: 'center', fontWeight: 700, color: '#0f172a' }}>
                          {toBengaliDigits(s.totalBookedSeats || 0)}/{toBengaliDigits(s.seatCapacity)}
                        </td>
                        <td style={{ ...cellStyle, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: '#0f172a' }}>
                          {formatTaka(fares.seatCol)}
                        </td>
                        <td style={{ ...cellStyle, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: '#0f172a' }}>
                          {formatTaka(fares.cargoCol)}
                        </td>
                        <td style={{ ...cellStyle, textAlign: 'right', fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: '#0f172a' }}>
                          {formatTaka(fares.totalCol)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr style={{ backgroundColor: '#e2e8f0', fontWeight: 800 }}>
                    <td colSpan={8} style={{ ...cellStyle, padding: '8px 6px', textAlign: 'right', backgroundColor: '#e2e8f0' }}>
                      রুট মোট ({toBengaliDigits(countTransportTrips(rg.trips).trips)} ট্রিপ / {toBengaliDigits(rg.trips.length)} সিঙ্গেল):
                    </td>
                    <td style={{ ...cellStyle, padding: '8px 5px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', backgroundColor: '#e2e8f0' }}>
                      {formatTaka(rg.trips.reduce((sum, s) => sum + getScheduleFares(s).seatCol, 0))}
                    </td>
                    <td style={{ ...cellStyle, padding: '8px 5px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', backgroundColor: '#e2e8f0' }}>
                      {formatTaka(rg.trips.reduce((sum, s) => sum + getScheduleFares(s).cargoCol, 0))}
                    </td>
                    <td style={{ ...cellStyle, padding: '8px 5px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', backgroundColor: '#e2e8f0' }}>
                      {formatTaka(rg.trips.reduce((sum, s) => sum + getScheduleFares(s).totalCol, 0))}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          ))}
        </div>
      );

    const renderFlatDownTable = () =>
      sortedDownTrips.length > 0 && (
        <div style={{ marginTop: '12px' }}>
          <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#15803d', marginBottom: '6px' }}>
            ২.২ ডাউন / ফিরতি ট্রিপ সময়ানুক্রমিক সিরিয়াল তালিকা (মোট {toBengaliDigits(countTransportTrips(sortedDownTrips).trips)} ট্রিপ / {toBengaliDigits(sortedDownTrips.length)} সিঙ্গেল):
          </div>
          <table className="report-table recon-compact-table" style={{ ...tableStyle, tableLayout: 'fixed' }}>
            <colgroup>
              <col style={{ width: '4%' }} />
              <col style={{ width: '13%' }} />
              <col style={{ width: '9%' }} />
              <col style={{ width: '8%' }} />
              <col style={{ width: '9.5%' }} />
              <col style={{ width: '9.5%' }} />
              <col style={{ width: '10%' }} />
              <col style={{ width: '10%' }} />
              <col style={{ width: '6.5%' }} />
              <col style={{ width: '6.5%' }} />
              <col style={{ width: '6.5%' }} />
              <col style={{ width: '7.5%' }} />
            </colgroup>
            <thead>
              <tr>
                <th style={thStyle}>ক্র.</th>
                <th style={{ ...thStyle, textAlign: 'left' }}>রুট</th>
                <th style={{ ...thStyle, textAlign: 'left' }}>ট্রিপ নং</th>
                <th style={thStyle}>ছাড়ার সময়</th>
                <th style={{ ...thStyle, textAlign: 'left' }}>গাড়ি নম্বর</th>
                <th style={{ ...thStyle, textAlign: 'left' }}>মালিক</th>
                <th style={{ ...thStyle, textAlign: 'left' }}>সুপারভাইজার</th>
                <th style={{ ...thStyle, textAlign: 'left' }}>ড্রাইভার</th>
                <th style={thStyle}>সিট</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>সিট ভাড়া</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>মালের ভাড়া</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>মোট টাকা</th>
              </tr>
            </thead>
            <tbody>
              {sortedDownTrips.map((s, idx) => {
                const fares = getScheduleFares(s);
                const rank = downProximityMap.get(s.id);
                const proxStyle = rank ? getProximityMarkingStyle(rank as 1 | 2 | 3) : null;
                const rowBg = idx % 2 === 1 ? '#f8fafc' : '#ffffff';
                const rowFg = '#0f172a';
                return (
                  <tr key={s.id} style={{ backgroundColor: rowBg, color: rowFg }}>
                    <td style={{ ...cellStyle, textAlign: 'center', fontWeight: 700, color: rowFg }}>
                      {toBengaliDigits(idx + 1)}
                    </td>
                    <td style={{ ...cellStyle, fontWeight: 700, color: rowFg }}>
                      {formatCompactRouteDisplay(s.routeNumber, s.routeName)}
                    </td>
                    <td style={{ ...cellStyle, fontWeight: 800, color: rowFg }}>{s.tripNo}</td>
                    <td style={{ ...cellStyle, textAlign: 'center', fontWeight: 700, color: rowFg }}>
                      {formatTime12Hour(s.departureTime)}
                      {rank && proxStyle ? (
                        <span
                          style={{
                            marginLeft: '4px',
                            padding: '1px 4px',
                            borderRadius: '3px',
                            background: proxStyle.badgeBackground,
                            color: proxStyle.badgeTextColor,
                            border: `1px solid ${proxStyle.borderColor}`,
                            fontSize: '9px',
                            fontWeight: 800,
                          }}
                        >
                          #{toBengaliDigits(rank)}
                        </span>
                      ) : null}
                    </td>
                    <td style={{ ...cellStyle, fontWeight: 700, color: rowFg }}>{s.vehicleRegNo}</td>
                    <td style={{ ...cellStyle, color: rowFg }}>{s.vehicleOwnerName || 'সাধারণ'}</td>
                    <td style={{ ...cellStyle, color: rowFg }}>{s.supervisor || '-'}</td>
                    <td style={{ ...cellStyle, color: rowFg }}>{s.driver || '-'}</td>
                    <td style={{ ...cellStyle, textAlign: 'center', fontWeight: 700, color: rowFg }}>
                      {toBengaliDigits(s.totalBookedSeats || 0)}/{toBengaliDigits(s.seatCapacity)}
                    </td>
                    <td style={{ ...cellStyle, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: rowFg }}>
                      {formatTaka(fares.seatCol)}
                    </td>
                    <td style={{ ...cellStyle, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: rowFg }}>
                      {formatTaka(fares.cargoCol)}
                    </td>
                    <td style={{ ...cellStyle, textAlign: 'right', fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: rowFg }}>
                      {formatTaka(fares.totalCol)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr style={{ backgroundColor: '#e2e8f0', fontWeight: 800 }}>
                <td colSpan={9} style={{ ...cellStyle, padding: '8px 6px', textAlign: 'right', backgroundColor: '#e2e8f0' }}>
                  ডাউন মোট ({toBengaliDigits(countTransportTrips(sortedDownTrips).trips)} ট্রিপ / {toBengaliDigits(sortedDownTrips.length)} সিঙ্গেল):
                </td>
                <td style={{ ...cellStyle, padding: '8px 5px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', backgroundColor: '#e2e8f0' }}>
                  {formatTaka(sortedDownTrips.reduce((sum, s) => sum + getScheduleFares(s).seatCol, 0))}
                </td>
                <td style={{ ...cellStyle, padding: '8px 5px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', backgroundColor: '#e2e8f0' }}>
                  {formatTaka(sortedDownTrips.reduce((sum, s) => sum + getScheduleFares(s).cargoCol, 0))}
                </td>
                <td style={{ ...cellStyle, padding: '8px 5px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', backgroundColor: '#e2e8f0' }}>
                  {formatTaka(sortedDownTrips.reduce((sum, s) => sum + getScheduleFares(s).totalCol, 0))}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      );

    return (
      <div
        id="printable-trip-report"
        className="p-4 sm:p-5 bg-white text-slate-900 font-sans"
        style={{ backgroundColor: '#ffffff', color: '#0f172a' }}
      >
        <div
          className="recon-print-header"
          style={{
            textAlign: 'center',
            borderBottom: '1.5px solid #0f172a',
            paddingBottom: '8px',
            marginBottom: '10px',
          }}
        >
          <h1
            className="recon-company-name"
            style={{
              fontSize: '19px',
              fontWeight: 800,
              color: '#0f172a',
              lineHeight: 1.35,
              margin: 0,
            }}
          >
            {user?.company?.name || 'কাউন্টার টিকেটিং'}
          </h1>
          <div
            className="recon-subtitle"
            style={{
              fontSize: '11px',
              fontWeight: 600,
              color: '#334155',
              marginTop: '3px',
              lineHeight: 1.4,
            }}
          >
            {subTab === 'up'
              ? 'আপ ট্রিপ শিডিউল'
              : subTab === 'down'
              ? 'ডাউন ট্রিপ শিডিউল ও ফিরতি লগ'
              : 'দৈনিক ট্রিপ ও ফিরতি লগ ডাটা টেবিল'}{' '}
            • {dateRangeTitle} • মোট ট্রিপ: {toBengaliDigits(countTransportTrips(filtered).trips)} টি ({toBengaliDigits(filtered.length)} সিঙ্গেল) • মোট আদায়: {formatTaka(totalRevenue)}
          </div>
        </div>

        {/* Table 1: Vehicle-wise Trip Counts */}
        {vehicleStatsList.length > 0 && (
          <div style={{ marginBottom: '10px' }}>
            <div style={{ fontSize: '11px', fontWeight: 800, color: '#0f172a', marginBottom: '5px' }}>
              ১. গাড়ি ও মালিকভিত্তিক ট্রিপ সংখ্যা সারসংক্ষেপ:
            </div>
            <table className="report-table recon-compact-table" style={{ ...tableStyle, tableLayout: 'fixed' }}>
              <colgroup>
                <col style={{ width: '6%' }} />
                <col style={{ width: '18%' }} />
                <col style={{ width: '24%' }} />
                <col style={{ width: '13%' }} />
                <col style={{ width: '13%' }} />
                <col style={{ width: '13%' }} />
                <col style={{ width: '13%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th style={thStyle}>ক্র.</th>
                  <th style={{ ...thStyle, textAlign: 'left' }}>গাড়ি নম্বর</th>
                  <th style={{ ...thStyle, textAlign: 'left' }}>গাড়ির মালিক</th>
                  <th style={thStyle}>আপ ট্রিপ</th>
                  <th style={thStyle}>ডাউন ট্রিপ</th>
                  <th style={thStyle}>মোট ট্রিপ</th>
                  <th style={thStyle}>বুকড সিট</th>
                </tr>
              </thead>
              <tbody>
                {vehicleStatsList.map((vs, idx) => (
                  <tr key={vs.regNo} style={{ backgroundColor: idx % 2 === 1 ? '#f8fafc' : '#ffffff' }}>
                    <td style={{ ...cellStyle, textAlign: 'center', fontWeight: 700 }}>{toBengaliDigits(idx + 1)}</td>
                    <td style={{ ...cellStyle, fontWeight: 800 }}>{vs.regNo}</td>
                    <td style={cellStyle}>{vs.ownerName || 'সাধারণ'}</td>
                    <td style={{ ...cellStyle, textAlign: 'center', fontWeight: 700, color: '#1e40af' }}>
                      {toBengaliDigits(vs.upTrips)}
                    </td>
                    <td style={{ ...cellStyle, textAlign: 'center', fontWeight: 700, color: '#065f46' }}>
                      {toBengaliDigits(vs.downTrips)}
                    </td>
                    <td style={{ ...cellStyle, textAlign: 'center', fontWeight: 800 }}>
                      {toBengaliDigits(vs.totalTrips)}
                    </td>
                    <td style={{ ...cellStyle, textAlign: 'center', fontWeight: 700 }}>
                      {toBengaliDigits(vs.bookedSeats)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {(subTab === 'all' || subTab === 'up') &&
          renderDirectionRouteTable('২.১ আপ ট্রিপ রুটভিত্তিক তালিকা (সময় অনুযায়ী):', '#0f172a', upRouteGroups, 'print-up')}
        {(subTab === 'all' || subTab === 'down') && renderFlatDownTable()}

        {filtered.length === 0 && (
          <div style={{ padding: '18px', textAlign: 'center', color: '#64748b', border: '1px solid #475569', fontWeight: 600 }}>
            নির্বাচিত তারিখে কোনো ট্রিপ পাওয়া যায়নি।
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3">
      <div className="space-y-3 print:hidden">
      {/* Compact Excel Top Header Card */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="bg-[#1d4ed8] px-3 py-2 text-white flex flex-col md:flex-row md:items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <CalendarDays className="w-4 h-4 shrink-0 text-[#93c5fd]" />
            <div className="min-w-0">
              <h2 className="text-xs sm:text-sm font-bold leading-tight truncate text-white">
                {subTab === 'up'
                  ? 'আপ ট্রিপ শিডিউল (রুট অনুযায়ী ড্রয়ার ভিউ)'
                  : subTab === 'down'
                  ? 'ডাউন ট্রিপ শিডিউল ও ফিরতি লগ'
                  : 'দৈনিক ট্রিপ শিডিউল ও ফিরতি লগ (একত্রে)'}
              </h2>
              <p className="hidden sm:block text-[10px] text-[#dbeafe] leading-tight">
                {subTab === 'up'
                  ? 'রুটের নামে ক্লিক বা টার্চ করলে ওই রুটের আপ ট্রিপ টেবিল খুলে যাবে'
                  : subTab === 'down'
                  ? 'গতকালের নাইটহোল্ড শুরুতে রেখে তারিখ ও এ.এম–পি.এম সময় অনুযায়ী ফিরতি লগ এবং ডাউন ট্রিপ'
                  : 'আপ, ডাউন ও ফিরতি লগ একসাথে দেখুন অথবা আলাদা আপ/ডাউন পেইজে যান'}
              </p>
            </div>
          </div>

          {/* Global Action Buttons */}
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {canManageTrips && (
              <>
                <button
                  type="button"
                  onClick={() => setShowForwardModal(true)}
                  className="px-2.5 py-1 bg-[#0284c7] hover:bg-[#0369a1] text-white border border-[#0ea5e9]/40 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer shadow-2xs"
                  title="গতকালের আপ ট্রিপ আজকের বা নির্ধারিত তারিখে ফরোয়ার্ড করুন"
                >
                  <Forward className="w-3.5 h-3.5" />
                  <span>আপ ট্রিপ ফরোয়ার্ড</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowPurgeModal(true)}
                  className="px-2.5 py-1 bg-[#be123c] hover:bg-[#9f1239] text-white border border-rose-400/40 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer shadow-2xs"
                  title="নির্দিষ্ট তারিখ পর্যন্ত পুরনো সকল আপ ও ডাউন ট্রিপ মুছে ফেলুন"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>পুরনো ট্রিপ ডিলিট</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={fetchSchedules}
              className="p-1.5 bg-[#1e40af] hover:bg-[#1d4ed8] text-white border border-[#3b82f6]/40 rounded-lg transition-colors cursor-pointer"
              title="রিফ্রেশ"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => downloadDailyTripsPDF(schedules, dateMode === 'single' ? date : `${startDate}_to_${endDate}`)}
              className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer shadow-2xs border border-rose-500"
              title="শুধু ডাটা টেবিল পিডিএফ ডাউনলোড"
            >
              <Download className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>

            <button
              type="button"
              onClick={handleExportCSV}
              className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white border border-emerald-500 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer shadow-2xs"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>

            <button
              type="button"
              onClick={() => setShowWhatsAppModal(true)}
              className="px-2.5 py-1 bg-teal-600 hover:bg-teal-700 text-white border border-teal-500 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer shadow-2xs"
              title="মালিকদের মোবাইলে হোয়াটসঅ্যাপে হিসাব পাঠান"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>WA মালিক</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="px-2.5 py-1 bg-[#1d4ed8] hover:bg-[#1e40af] text-white border border-[#1e40af] rounded-lg text-[11px] font-bold shadow-2xs transition-all flex items-center gap-1 cursor-pointer"
              title="শুধু টেবিল প্রিন্ট"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>প্রিন্ট</span>
            </button>

            <button
              type="button"
              onClick={() => setShowReportModal(true)}
              className="px-2.5 py-1 bg-[#1e3a8a] hover:bg-[#172554] text-white border border-[#1e40af] rounded-lg text-[11px] font-bold shadow-2xs transition-all flex items-center gap-1 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>প্রিভিউ</span>
            </button>
          </div>
        </div>

        {/* Sub-page Quick Switch Strip (একত্রে / আপ ট্রিপ শিডিউল / ডাউন ট্রিপ শিডিউল) */}
        {onSubTabChange && (
          <div className="px-3 py-2 bg-[#f8fafc] border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 vms-tab-group p-1 rounded-xl text-xs font-bold">
              <button
                type="button"
                onClick={() => onSubTabChange('all')}
                className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-all cursor-pointer ${
                  subTab === 'all' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>দৈনিক শিডিউল (একত্রে)</span>
              </button>
              <button
                type="button"
                onClick={() => onSubTabChange('up')}
                className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-all cursor-pointer ${
                  subTab === 'up' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                <ArrowUpCircle className="w-3.5 h-3.5" />
                <span>আপ ট্রিপ শিডিউল</span>
              </button>
              <button
                type="button"
                onClick={() => onSubTabChange('down')}
                className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-all cursor-pointer ${
                  subTab === 'down' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                <ArrowDownCircle className="w-3.5 h-3.5" />
                <span>ডাউন ট্রিপ ও ফিরতি লগ</span>
                {allPendingReturnTrips.length > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] font-black bg-amber-500 text-white">
                    {toBengaliDigits(allPendingReturnTrips.length)}
                  </span>
                )}
              </button>
            </div>
            <span className="text-[11px] font-semibold text-slate-500 hidden md:inline">
              {subTab === 'up'
                ? 'রুটের নামে ক্লিক করে টেবিল খুলুন / বন্ধ করুন'
                : subTab === 'down'
                ? 'ফিরতি লগ (তারিখ ও এ.এম–পি.এম অনুযায়ী) + ডাউন ট্রিপ তালিকা'
                : 'দৈনিক ট্রিপের আপ, ডাউন ও ফিরতি লগ একত্রে'}
            </span>
          </div>
        )}
      </div>

      {/* Advanced Filter Bar (Single Date vs Date Range, Direction, Vehicle, Search) */}
      <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-2xs space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
          {/* Mode Switch: Single Date vs Date-to-Date */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-600 flex items-center gap-1">
              <Filter className="w-3.5 h-3.5 text-[#1d4ed8]" />
              তারিখের ফিল্টার:
            </span>
            <div className="flex vms-tab-group p-1 rounded-xl text-xs font-bold gap-1">
              <button
                type="button"
                onClick={() => setDateMode('single')}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                  dateMode === 'single' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                একক তারিখ
              </button>
              <button
                type="button"
                onClick={() => setDateMode('range')}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                  dateMode === 'range' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                তারিখ টু তারিখ (রেঞ্জ)
              </button>
            </div>
          </div>

          {/* Direction / Sub-view Filter Tabs */}
          {subTab === 'all' ? (
            <div className="flex flex-wrap vms-tab-group p-1 rounded-xl text-xs font-bold gap-1">
              <button
                type="button"
                onClick={() => setDirectionTab('ALL')}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                  directionTab === 'ALL' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                উভয় দিক (ALL)
              </button>
              <button
                type="button"
                onClick={() => setDirectionTab('UP')}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                  directionTab === 'UP' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                আপ ট্রিপ
              </button>
              <button
                type="button"
                onClick={() => setDirectionTab('DOWN')}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                  directionTab === 'DOWN' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                ডাউন ট্রিপ
              </button>
              <button
                type="button"
                onClick={() => setDirectionTab('PENDING_RETURN')}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                  directionTab === 'PENDING_RETURN' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                <span>ফিরতি বাকি</span>
                {allPendingReturnTrips.length > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] font-black bg-amber-500 text-white">
                    {toBengaliDigits(allPendingReturnTrips.length)}
                  </span>
                )}
              </button>
            </div>
          ) : subTab === 'down' ? (
            <div className="flex flex-wrap vms-tab-group p-1 rounded-xl text-xs font-bold gap-1">
              <button
                type="button"
                onClick={() => setDownViewFilter('BOTH')}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                  downViewFilter === 'BOTH' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                ফিরতি লগ + ডাউন ট্রিপ
              </button>
              <button
                type="button"
                onClick={() => setDownViewFilter('PENDING_ONLY')}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                  downViewFilter === 'PENDING_ONLY' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                <span>শুধু ফিরতি বাকি</span>
                {allPendingReturnTrips.length > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] font-black bg-amber-500 text-white">
                    {toBengaliDigits(allPendingReturnTrips.length)}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setDownViewFilter('DOWN_ONLY')}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                  downViewFilter === 'DOWN_ONLY' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                শুধু ডাউন ট্রিপ
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#1e3a8a] dark:text-[#00f0ff] bg-[#eff6ff] dark:bg-[#112242] px-2.5 py-1 rounded-xl border border-[#bfdbfe] dark:border-[#1e3a8a]">
              <ArrowUpCircle className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#00f0ff]" />
              <span>রুট ড্রয়ার মোড — রুটের নামে ক্লিক করে টেবিল খুলুন</span>
            </div>
          )}
        </div>

        {/* Inputs row: Dates & Vehicle Select & Search */}
        <div className="flex flex-wrap items-center gap-2.5">
          {dateMode === 'single' ? (
            <div className="flex items-center gap-2 bg-[#f8fafc] dark:bg-[#0b162c] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-[#1e3358] text-xs font-semibold">
              <Calendar className="w-4 h-4 text-[#1d4ed8] dark:text-[#38bdf8]" />
              <span className="text-slate-500 dark:text-slate-400 text-[11px]">তারিখ:</span>
              <DateInput
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="bg-transparent outline-none cursor-pointer font-bold text-[#1e3a8a] dark:text-white"
              />
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2 bg-[#f8fafc] dark:bg-[#0b162c] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-[#1e3358] text-xs font-semibold">
                <Calendar className="w-4 h-4 text-[#1d4ed8] dark:text-[#38bdf8]" />
                <span className="text-slate-500 dark:text-slate-400 text-[11px]">শুরু:</span>
                <DateInput
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="bg-transparent outline-none cursor-pointer font-bold text-[#1e3a8a] dark:text-white"
                />
              </div>
              <span className="text-xs text-slate-400 font-bold">হতে</span>
              <div className="flex items-center gap-2 bg-[#f8fafc] dark:bg-[#0b162c] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-[#1e3358] text-xs font-semibold">
                <Calendar className="w-4 h-4 text-[#1d4ed8] dark:text-[#38bdf8]" />
                <span className="text-slate-500 dark:text-slate-400 text-[11px]">শেষ:</span>
                <DateInput
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="bg-transparent outline-none cursor-pointer font-bold text-[#1e3a8a] dark:text-white"
                />
              </div>
            </div>
          )}

          {/* Vehicle Filter Dropdown */}
          <div className="flex items-center gap-2 bg-[#f8fafc] dark:bg-[#0b162c] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-[#1e3358] text-xs font-semibold">
            <Bus className="w-4 h-4 text-[#1d4ed8] dark:text-[#38bdf8]" />
            <span className="text-slate-500 dark:text-slate-400 text-[11px]">গাড়ি ফিল্টার:</span>
            <select
              value={selectedVehicle}
              onChange={(e) => setSelectedVehicle(e.target.value)}
              className="bg-transparent outline-none cursor-pointer font-bold text-[#1e3a8a] dark:text-white"
            >
              <option value="ALL">সকল গাড়ি ({vehicles.length} টি)</option>
              {vehicles.map((v) => (
                <option key={v.id} value={v.regNo}>
                  {v.regNo} ({v.ownerName || 'সাধারণ'})
                </option>
              ))}
            </select>
          </div>

          {/* Search Box */}
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="ট্রিপ নং, গাড়ি, মালিক বা সুপারভাইজার..."
              className="w-full pl-9 pr-3 py-1.5 bg-[#f8fafc] dark:bg-[#0b162c] border border-slate-200 dark:border-[#1e3358] rounded-xl text-xs outline-none focus:bg-white focus:ring-1 focus:ring-[#1d4ed8] font-medium"
            />
          </div>
        </div>
      </div>

      {/* Up & Down Trip Analytics / KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        {/* Card 1: UP Trip KPI (or Pending Return KPI on 'down' page) */}
        {subTab === 'down' ? (
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs relative overflow-hidden">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#1e3a8a] uppercase tracking-wide">
                ফিরতি বাকি (ফিরতি লগ)
              </span>
              <span className="w-7 h-7 rounded-lg bg-amber-500 text-white flex items-center justify-center font-bold text-xs">
                RT
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-black text-slate-900">
                {toBengaliDigits(pendingReturnTrips.length)}
              </span>
              <span className="text-xs text-slate-500 font-semibold">টি গাড়ি ঢাকায় অপেক্ষমাণ</span>
            </div>
            <div className="mt-2 pt-2 border-t border-slate-200 text-xs text-slate-600 flex items-center justify-between">
              <span>নাইটহোল্ড (পূর্ববর্তী):</span>
              <strong className="text-[#1e3a8a] font-bold">
                {toBengaliDigits(
                  pendingReturnTrips.filter(
                    (t) => Boolean(t.isNightHold) || normalizeSortableDate(t.date) < activeReferenceDate
                  ).length
                )}{' '}
                টি
              </strong>
            </div>
          </div>
        ) : (
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs relative overflow-hidden">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#1e3a8a] uppercase tracking-wide">
                আপ ট্রিপ (UP Trips)
              </span>
              <span className="w-7 h-7 rounded-lg bg-[#1e3a8a] text-white flex items-center justify-center font-bold text-xs">
                UP
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-black text-slate-900">{toBengaliDigits(countTransportTrips(upTrips).trips)}</span>
              <span className="text-xs text-slate-500 font-semibold">ট্রিপ ({toBengaliDigits(upTrips.length)} সিঙ্গেল)</span>
            </div>
            <div className="mt-2 pt-2 border-t border-slate-200 text-xs text-slate-600 flex items-center justify-between">
              <span>অংশগ্রহণকারী গাড়ি:</span>
              <strong className="text-[#1e3a8a] font-bold">{toBengaliDigits(uniqueUpVehicles)} টি অনন্য বাস</strong>
            </div>
          </div>
        )}

        {/* Card 2: DOWN Trip KPI (or UP Routes count on 'up' page) */}
        {subTab === 'up' ? (
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs relative overflow-hidden">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#1d4ed8] uppercase tracking-wide">
                সক্রিয় রুট (ড্রয়ার)
              </span>
              <span className="w-7 h-7 rounded-lg bg-[#1d4ed8] text-white flex items-center justify-center font-bold text-xs">
                RT
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-black text-slate-900">
                {toBengaliDigits(upRouteGroups.length)}
              </span>
              <span className="text-xs text-slate-500 font-semibold">টি রুটে আপ ট্রিপ</span>
            </div>
            <div className="mt-2 pt-2 border-t border-slate-200 text-xs text-slate-600 flex items-center justify-between">
              <span>খোলা টেবিল:</span>
              <strong className="text-[#1d4ed8] font-bold">
                {toBengaliDigits(Object.values(expandedUpRoutes).filter(Boolean).length)} টি রুট
              </strong>
            </div>
          </div>
        ) : (
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs relative overflow-hidden">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#1d4ed8] uppercase tracking-wide">
                ডাউন ট্রিপ (DOWN Trips)
              </span>
              <span className="w-7 h-7 rounded-lg bg-[#1d4ed8] text-white flex items-center justify-center font-bold text-xs">
                DN
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-black text-slate-900">{toBengaliDigits(countTransportTrips(downTrips).trips)}</span>
              <span className="text-xs text-slate-500 font-semibold">ট্রিপ ({toBengaliDigits(downTrips.length)} সিঙ্গেল)</span>
            </div>
            <div className="mt-2 pt-2 border-t border-slate-200 text-xs text-slate-600 flex items-center justify-between">
              <span>অংশগ্রহণকারী গাড়ি:</span>
              <strong className="text-[#1d4ed8] font-bold">{toBengaliDigits(uniqueDownVehicles)} টি অনন্য বাস</strong>
            </div>
          </div>
        )}

        {/* Overall Fleet Activity */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#1e3a8a] uppercase tracking-wide">
              মোট সক্রিয় গাড়ি ও ট্রিপ
            </span>
            <span className="w-7 h-7 rounded-lg bg-[#1e40af] text-[#93c5fd] flex items-center justify-center font-bold text-xs">
              <Bus className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-slate-900">{toBengaliDigits(countTransportTrips(filtered).trips)}</span>
            <span className="text-xs text-slate-500 font-semibold">মোট ট্রিপ ({toBengaliDigits(filtered.length)} সিঙ্গেল)</span>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-200 text-xs text-slate-600 flex items-center justify-between">
            <span>চলমান মোট গাড়ি:</span>
            <strong className="text-[#1e3a8a] font-bold">{toBengaliDigits(totalUniqueVehicles)} টি গাড়ি</strong>
          </div>
        </div>

        {/* Passenger & Revenue */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#1d4ed8] uppercase tracking-wide">
              যাত্রী ও মোট ভাড়া আদায়
            </span>
            <span className="w-7 h-7 rounded-lg bg-[#eff6ff] text-[#1d4ed8] border border-[#bfdbfe] flex items-center justify-center font-bold text-xs">
              <TrendingUp className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-slate-900">{toBengaliDigits(totalBookedSeats)}</span>
            <span className="text-xs text-slate-500 font-semibold">টি বুকড সিট</span>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-200 text-xs text-slate-600 space-y-1">
            <div className="flex items-center justify-between">
              <span>মোট আদায় (সিট+মাল):</span>
              <strong className="text-[#1d4ed8] font-black tabular-nums">{formatTaka(totalRevenue)}</strong>
            </div>
            <div className="flex items-center justify-between text-[10px] text-slate-500">
              <span>সিট: {formatTaka(totalSeatRevenue)}</span>
              <span>মাল: {formatTaka(totalCargoRevenue)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Action Success / Error Alerts */}
      {actionSuccessMsg && (
        <div className="p-4 bg-[#eff6ff] border border-[#bfdbfe] rounded-2xl text-xs font-bold text-[#1e3a8a] flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-5 h-5 text-[#1d4ed8] shrink-0" />
            <span>{actionSuccessMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionSuccessMsg('')}
            className="text-[#1e3a8a] hover:text-[#1d4ed8] font-black px-2 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}
      {actionErrorMsg && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-2xl text-xs font-bold text-red-700 flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
            <span>{actionErrorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionErrorMsg('')}
            className="text-red-700 hover:text-red-900 font-black px-2 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Arrived Vehicles with Pending Return Legs (ফিরতি বাকি — ঢাকায় আসা গাড়ি / ফিরতি লগ) */}
      {((subTab === 'all' && directionTab !== 'UP' && directionTab !== 'DOWN' && pendingReturnTrips.length > 0) ||
        (subTab === 'down' && downViewFilter !== 'DOWN_ONLY')) && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="bg-[#1e3a8a] px-5 py-3 border-b border-[#1e40af] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-white">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-black text-white flex items-center gap-2">
                  <span>ফিরতি লগ — ঢাকায় আসা গাড়ি (ফিরতি বাকি)</span>
                  <span className="text-xs font-bold text-white bg-white/15 px-2 py-0.5 rounded-full">
                    {toBengaliDigits(pendingReturnTrips.length)} টি বাকি
                  </span>
                </h3>
              </div>
              <p className="text-[11px] text-[#dbeafe] mt-0.5">
                সব রুটের গাড়ি তারিখ (গতকালের নাইটহোল্ড শুরুতে) ও সময় (AM থেকে PM) অনুযায়ী সিরিয়াল করা হয়েছে। &quot;ফিরতি ট্রিপ&quot; চেপে ডাউন ট্রিপ তৈরি করুন।
              </p>
            </div>
            <div className="text-[11px] text-[#dbeafe] font-semibold bg-white/15 px-3 py-1 rounded-xl border border-white/20 shrink-0">
              তারিখ ও এ.এম–পি.এম অনুযায়ী ক্রমিক
            </div>
          </div>

          {pendingReturnTrips.length === 0 ? (
            <div className="py-8 text-center text-xs font-semibold text-slate-500">
              বর্তমানে ফিরতি বাকি থাকা কোনো গাড়ি পাওয়া যায়নি।
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[#1d4ed8] text-white font-bold border-b border-[#1e40af]">
                    <th className="px-3 py-2.5 text-center border-r border-blue-600/60 w-12">সিরিয়াল</th>
                    <th className="px-4 py-2.5 text-left border-r border-blue-600/60">গাড়ি নম্বর ও মালিক</th>
                    <th className="px-4 py-2.5 text-left border-r border-blue-600/60">আপ রুট ও ট্রিপ নং</th>
                    <th className="px-4 py-2.5 text-left border-r border-blue-600/60">সুপারভাইজার</th>
                    <th className="px-4 py-2.5 text-center border-r border-blue-600/60">তারিখ ও ছাড়ার সময়</th>
                    <th className="px-4 py-2.5 text-center border-r border-blue-600/60">স্ট্যাটাস</th>
                    <th className="px-4 py-2.5 text-right">পদক্ষেপ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {pendingReturnTrips.map((trip, idx) => {
                    const tripDateNorm = normalizeSortableDate(trip.date);
                    const isPrevDayHold =
                      Boolean(trip.isNightHold) || tripDateNorm < activeReferenceDate;
                    const shade = getRouteShadeStyle(trip.routeNumber, trip.routeName);
                    return (
                      <tr key={trip.id} className="odd:bg-white even:bg-[#f1f5f9] hover:bg-[#eff6ff] transition-colors">
                        <td className="px-3 py-3 text-center font-mono font-black text-slate-900 border-r border-slate-200">
                          {toBengaliDigits(idx + 1)}
                        </td>
                        <td className="px-4 py-3 font-mono font-black text-slate-900 border-r border-slate-200">
                          <div>{trip.vehicleRegNo}</div>
                          {trip.vehicleOwnerName && (
                            <span className="text-[10px] text-slate-500 font-sans font-normal">
                              {trip.vehicleOwnerName}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-700 border-r border-slate-200">
                          <span
                            className="inline-block px-2 py-0.5 rounded-md border text-[11px] font-bold"
                            style={{
                              background: shade.background,
                              borderColor: shade.borderColor,
                              color: shade.textColor,
                              boxShadow: shade.badgeShadow,
                            }}
                          >
                            {formatCompactRouteDisplay(trip.routeNumber, trip.routeName)}
                          </span>
                          <div className="text-[10px] text-[#1d4ed8] font-mono font-bold mt-0.5">{trip.tripNo}</div>
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-700 border-r border-slate-200">
                          {trip.supervisor}
                        </td>
                        <td className="px-4 py-3 text-center border-r border-slate-200">
                          <div className="font-mono font-black text-slate-900">
                            {formatTime12Hour(trip.departureTime)}
                          </div>
                          <div className="text-[10px] text-slate-600 mt-0.5">
                            {formatBengaliDate(trip.date)}
                          </div>
                          {isPrevDayHold && (
                            <span className="inline-flex items-center gap-1 mt-1 px-1.5 py-0.5 rounded bg-[#1e3a8a] text-white text-[9.5px] font-bold">
                              <Moon className="w-2.5 h-2.5 text-[#93c5fd]" />
                              <span>নাইটহোল্ড</span>
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-center border-r border-slate-200">
                          <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#1e40af] text-white inline-flex items-center gap-1">
                            <span>ফিরতি বাকি</span>
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {canManageTrips ? (
                            <button
                              type="button"
                              onClick={() => handleOpenReturnModal(trip)}
                              className="text-[#dc2626] hover:text-[#b91c1c] bg-transparent border-0 shadow-none px-1 py-0.5 font-extrabold text-xs inline-flex items-center gap-1 cursor-pointer underline-offset-2 hover:underline"
                            >
                              <span>➔ ফিরতি ট্রিপ</span>
                            </button>
                          ) : (
                            <span className="text-[11px] font-semibold text-slate-500">
                              সমন্বয়ক/ম্যানেজার
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Schedules Cards / Excel Table View */}
      {!(subTab === 'down' && downViewFilter === 'PENDING_ONLY') && (
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
        <h3 className="text-sm font-black text-slate-800 flex items-center gap-2">
          <span>
            {subTab === 'up'
              ? 'আপ ট্রিপ রুট তালিকা'
              : subTab === 'down'
              ? 'ডাউন ট্রিপের তালিকা'
              : 'ট্রিপের পূর্ণাঙ্গ তালিকা'}
          </span>
          <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-[#eff6ff] text-[#1e3a8a] border border-[#bfdbfe]">
            {toBengaliDigits(countTransportTrips(filtered).trips)} ট্রিপ ({toBengaliDigits(filtered.length)} সিঙ্গেল)
          </span>
        </h3>

        {/* View Toggle */}
        <div className="flex flex-wrap items-center gap-1 vms-tab-group p-1 rounded-xl text-xs font-bold">
          <button
            type="button"
            onClick={() => setDisplayMode('excel')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              displayMode === 'excel' ? 'vms-tab-selected' : 'vms-tab-idle'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>এক্সেল শিট ভিউ</span>
          </button>
          <button
            type="button"
            onClick={() => setDisplayMode('weekly')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              displayMode === 'weekly' ? 'vms-tab-selected' : 'vms-tab-idle'
            }`}
          >
            <CalendarDays className="w-3.5 h-3.5" />
            <span>সাপ্তাহিক ক্যালেন্ডার</span>
          </button>
          <button
            type="button"
            onClick={() => setDisplayMode('cards')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              displayMode === 'cards' ? 'vms-tab-selected' : 'vms-tab-idle'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>কার্ড ভিউ</span>
          </button>
        </div>
      </div>
      )}

      {/* WEEKLY CALENDAR TIMELINE VIEW */}
      {subTab === 'down' && downViewFilter === 'PENDING_ONLY' ? null : displayMode === 'weekly' ? (
        <WeeklyScheduleTimeline
          schedules={filtered}
          vehicles={vehicles}
          supervisorsList={supervisorsList}
          weekStartDate={weekStartDate}
          onChangeWeekStartDate={setWeekStartDate}
          canManageTrips={canManageTrips}
          loading={loading}
          onReassignTrip={handleReassignTrip}
          onSelectTripForBooking={canBookSeats ? onSelectTripForBooking : undefined}
        />
      ) : displayMode === 'excel' ? (
        <div className="space-y-8">
          {/* Helper function to render a route table */}
          {(() => {
            const renderRouteTable = (group: RouteTripGroup, direction: 'UP' | 'DOWN') => {
              const groupTotals = group.trips.reduce(
                (acc, sch) => {
                  const fares = getScheduleFares(sch);
                  acc.seats += sch.totalBookedSeats || 0;
                  acc.seatCol += fares.seatCol;
                  acc.cargoCol += fares.cargoCol;
                  acc.totalCol += fares.totalCol;
                  return acc;
                },
                { seats: 0, seatCol: 0, cargoCol: 0, totalCol: 0 }
              );

              const routeShade = getRouteShadeStyle(group.routeNumber, group.routeName);
              const groupTripCount = countTransportTrips(group.trips).trips;
              const drawerKey = `${group.routeNumber}__${group.routeName}`;
              const isDrawerMode = subTab === 'up' && direction === 'UP';
              const isDrawerOpen = isDrawerMode ? Boolean(expandedUpRoutes[drawerKey]) : true;

              const headerInner = (
                <>
                  <div className="flex items-center gap-2 min-w-0">
                    {isDrawerMode && (
                      <span className="w-6 h-6 rounded-md bg-white/90 dark:bg-[#0f1d36] border border-slate-300 dark:border-[#274377] flex items-center justify-center shrink-0 text-slate-800 dark:text-white shadow-2xs">
                        {isDrawerOpen ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                      </span>
                    )}
                    <span
                      className="px-2.5 py-0.5 rounded-md text-[11px] font-black border shrink-0"
                      style={{
                        background: routeShade.badgeBackground,
                        color: routeShade.badgeTextColor,
                        borderColor: routeShade.borderColor,
                        boxShadow: routeShade.badgeShadow,
                      }}
                    >
                      {toBengaliDigits(group.routeNumber)} নং রুট
                    </span>
                    <h4
                      className="font-extrabold text-xs sm:text-sm tracking-tight truncate text-left"
                      style={{ color: routeShade.textColor }}
                    >
                      {stripRouteNumberPrefix(group.routeName)}
                    </h4>
                  </div>
                  <div className="text-[11px] font-semibold flex flex-wrap items-center gap-1.5 shrink-0">
                    <strong className="px-2 py-0.5 bg-white/90 dark:bg-[#0f1d36] text-slate-900 dark:text-white rounded-md border border-slate-200 dark:border-[#274377] shadow-2xs">
                      {toBengaliDigits(groupTripCount)} ট্রিপ ({toBengaliDigits(group.trips.length)} সিঙ্গেল)
                    </strong>
                    {isDrawerMode && (
                      <>
                        <span className="px-2 py-0.5 bg-white/90 dark:bg-[#0f1d36] text-slate-900 dark:text-slate-100 rounded-md border border-slate-200 dark:border-[#274377] text-[10.5px] font-bold">
                          {toBengaliDigits(groupTotals.seats)} সিট · {formatTaka(groupTotals.totalCol)}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-[#1d4ed8] text-white text-[10px] font-extrabold">
                          {isDrawerOpen ? 'বন্ধ করুন' : 'টেবিল খুলুন'}
                        </span>
                      </>
                    )}
                    {!isDrawerMode && (
                      <span
                        className="text-[10.5px] font-bold opacity-90 hidden sm:inline"
                        style={{ color: routeShade.textColor }}
                      >
                        (সময় অনুযায়ী ১, ২, ৩ ক্রমিক)
                      </span>
                    )}
                  </div>
                </>
              );

              return (
                <div
                  key={`${direction}-${group.routeNumber}-${group.routeName}`}
                  className={`${isDrawerMode ? 'mb-2.5' : 'mb-4'} bg-white rounded-xl border-2 shadow-sm overflow-hidden`}
                  style={{ borderColor: routeShade.borderColor }}
                >
                  {/* 4-Color Beveled Route Header Banner (Clickable Drawer Toggle in 'আপ ট্রিপ শিডিউল') */}
                  {isDrawerMode ? (
                    <button
                      type="button"
                      onClick={() => toggleUpRouteDrawer(drawerKey)}
                      aria-expanded={isDrawerOpen}
                      className={`no-bevel w-full px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 cursor-pointer transition-opacity hover:opacity-95 ${
                        isDrawerOpen ? 'border-b-2' : ''
                      }`}
                      style={{
                        background: routeShade.background,
                        color: routeShade.textColor,
                        borderBottomColor: routeShade.borderColor,
                        boxShadow: routeShade.bevelShadow,
                      }}
                    >
                      {headerInner}
                    </button>
                  ) : (
                    <div
                      className="px-3 py-2 border-b-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5"
                      style={{
                        background: routeShade.background,
                        color: routeShade.textColor,
                        borderBottomColor: routeShade.borderColor,
                        boxShadow: routeShade.bevelShadow,
                      }}
                    >
                      {headerInner}
                    </div>
                  )}

                  {isDrawerOpen && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-[#1d4ed8] border-b border-[#1e40af] text-white font-bold uppercase text-[11px]">
                          <th className="py-2.5 px-2.5 border-r border-blue-600/60 text-center w-12">সিরিয়াল</th>
                          <th className="py-2.5 px-2.5 border-r border-blue-600/60">ট্রিপ নং</th>
                          <th className="py-2.5 px-2.5 border-r border-blue-600/60">ছাড়ার সময়</th>
                          <th className="py-2.5 px-2.5 border-r border-blue-600/60">গাড়ি নম্বর</th>
                          <th className="py-2.5 px-2.5 border-r border-blue-600/60">মালিকের নাম</th>
                          <th className="py-2.5 px-2.5 border-r border-blue-600/60">সুপারভাইজার</th>
                          <th className="py-2.5 px-2.5 border-r border-blue-600/60">ড্রাইভার</th>
                          <th className="py-2.5 px-2.5 border-r border-blue-600/60 text-center">সিট বুকিং</th>
                          <th className="py-2.5 px-2.5 border-r border-blue-600/60 text-right">সিট ভাড়া</th>
                          <th className="py-2.5 px-2.5 border-r border-blue-600/60 text-right">মালের ভাড়া</th>
                          <th className="py-2.5 px-2.5 border-r border-blue-600/60 text-right font-black">মোট টাকা</th>
                          <th className="py-2.5 px-2.5 border-r border-blue-600/60 text-center">ফিরতি / সমন্বয়</th>
                          <th className="py-2.5 px-2.5 text-right">পদক্ষেপ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 font-medium text-slate-950">
                        {group.trips.map((sch) => {
                          const booked = sch.totalBookedSeats || 0;
                          const effectiveCap = getEffectiveSeatCapacity(sch.seatCapacity, sch.hasEngineCoverSeats);
                          const percent = effectiveCap > 0 ? Math.round((booked / effectiveCap) * 100) : 0;
                          const fares = getScheduleFares(sch);

                          return (
                            <tr key={sch.id} className="odd:bg-white even:bg-[#f1f5f9] hover:bg-[#eff6ff] transition-colors text-slate-950">
                              <td className="py-2.5 px-2.5 border-r border-slate-200 text-center font-mono font-bold text-slate-950">
                                {toBengaliDigits(sch.serialInRoute)}
                              </td>
                              <td className="py-2.5 px-2.5 border-r border-slate-200 font-mono font-bold text-slate-950">
                                {sch.tripNo}
                              </td>
                              <td className="py-2.5 px-2.5 border-r border-slate-200">
                                <span className="font-bold text-slate-950 text-xs px-2 py-0.5 rounded bg-[#f8fafc] border border-slate-200 font-mono whitespace-nowrap">
                                  {formatTime12Hour(sch.departureTime)}
                                </span>
                                <span className="text-[10px] text-slate-600 block font-normal mt-0.5">
                                  {formatBengaliDate(sch.date)}
                                </span>
                              </td>
                              <td className="py-2.5 px-2.5 border-r border-slate-200 font-bold text-slate-950">
                                {!sch.vehicleId || sch.vehicleRegNo === 'অনির্ধারিত' ? (
                                  <div className="space-y-0.5">
                                    <div className="text-amber-700 font-extrabold">অনির্ধারিত</div>
                                    {canManageTrips && (
                                      <button
                                        type="button"
                                        onClick={() => handleOpenEdit(sch)}
                                        className="text-[10px] font-bold text-[#1d4ed8] hover:underline cursor-pointer"
                                      >
                                        + গাড়ি যুক্ত করুন
                                      </button>
                                    )}
                                  </div>
                                ) : (
                                  <>
                                    <div>{sch.vehicleRegNo}</div>
                                    <span className="text-[10px] text-slate-600 font-normal">
                                      {toBengaliDigits(effectiveCap)} সিট · ৳{toBengaliDigits(sch.fare)}
                                    </span>
                                  </>
                                )}
                              </td>
                              <td className="py-2.5 px-2.5 border-r border-slate-200 text-slate-950">
                                {sch.vehicleOwnerName || 'সাধারণ'}
                              </td>
                              <td className="py-2.5 px-2.5 border-r border-slate-200 text-slate-950">
                                <div>{sch.supervisor || 'অনির্ধারিত'}</div>
                                {sch.supervisorPhone && (
                                  <div className="text-[10px] text-slate-600">{sch.supervisorPhone}</div>
                                )}
                              </td>
                              <td className="py-2.5 px-2.5 border-r border-slate-200 text-slate-950">
                                {sch.driver || 'অনির্ধারিত'}
                              </td>
                              <td className="py-2.5 px-2.5 border-r border-slate-200 text-center text-slate-950">
                                <div className="font-bold text-slate-950">
                                  {toBengaliDigits(booked)}/{toBengaliDigits(effectiveCap)}
                                </div>
                                <div className="text-[10px] text-slate-600 font-semibold">
                                  {toBengaliDigits(percent)}% পূর্ণ
                                </div>
                              </td>
                              <td className="py-2.5 px-2.5 border-r border-slate-200 text-right font-bold text-slate-950 tabular-nums whitespace-nowrap">
                                {formatTaka(fares.seatCol)}
                              </td>
                              <td className="py-2.5 px-2.5 border-r border-slate-200 text-right font-bold text-slate-950 tabular-nums whitespace-nowrap">
                                {formatTaka(fares.cargoCol)}
                              </td>
                              <td className="py-2.5 px-2.5 border-r border-slate-200 text-right font-black text-slate-950 tabular-nums whitespace-nowrap">
                                {formatTaka(fares.totalCol)}
                              </td>
                              <td className="py-2.5 px-2.5 border-r border-slate-200 text-center">
                                {sch.direction === 'UP' && !sch.returnTripCreated && (
                                  canManageTrips ? (
                                    <button
                                      type="button"
                                      onClick={() => handleOpenReturnModal(sch)}
                                      className="text-[#dc2626] hover:text-[#b91c1c] bg-transparent border-0 shadow-none text-[11px] font-extrabold cursor-pointer inline-flex items-center gap-1 hover:underline"
                                    >
                                      <span>➔ ফিরতি ট্রিপ</span>
                                    </button>
                                  ) : (
                                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-[#f8fafc] text-slate-600 border border-slate-200">
                                      ফিরতি বাকি
                                    </span>
                                  )
                                )}
                                {sch.direction === 'UP' && sch.returnTripCreated && (
                                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#eff6ff] text-[#1d4ed8] border border-[#bfdbfe] inline-flex items-center gap-1">
                                    <CheckCircle className="w-3 h-3 text-[#1d4ed8]" />
                                    <span>১টি পূর্ণাঙ্গ ট্রিপ সম্পন্ন</span>
                                  </span>
                                )}
                                {sch.direction === 'DOWN' && sch.linkedTripId && (
                                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#f8fafc] text-[#1e3a8a] border border-slate-200 inline-flex items-center gap-1">
                                    <ArrowRight className="w-3 h-3 text-[#1d4ed8]" />
                                    <span>ফিরতি ডাউন (সমন্বয়কৃত)</span>
                                  </span>
                                )}
                                {sch.direction === 'DOWN' && !sch.linkedTripId && (
                                  <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-[#f8fafc] text-slate-600 border border-slate-200">
                                    স্বতন্ত্র ডাউন
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-2.5 text-right">
                                <div className="flex items-center justify-end gap-1.5">
                                  {canBookSeats && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (onSelectTripForBooking) onSelectTripForBooking(sch.id, sch.direction);
                                      }}
                                      className="px-2.5 py-1 bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded text-[11px] font-bold shadow-xs cursor-pointer inline-flex items-center gap-1"
                                    >
                                      <Armchair className="w-3 h-3" />
                                      <span>বুকিং</span>
                                    </button>
                                  )}
                                  {canManageTrips && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => handleOpenEdit(sch)}
                                        className="p-1 text-[#1d4ed8] hover:bg-[#eff6ff] rounded transition-colors cursor-pointer"
                                        title="এডিট"
                                      >
                                        <Edit3 className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteTrip(sch)}
                                        className="p-1 text-[#1e3a8a] hover:bg-[#1e3a8a] hover:text-white rounded transition-colors cursor-pointer"
                                        title="মুছে ফেলুন"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot className="bg-[#eff6ff] border-t-2 border-[#bfdbfe] font-black text-xs text-[#1e3a8a]">
                        <tr>
                          <td colSpan={7} className="py-2 px-3 border-r border-[#bfdbfe] text-right">
                            রুট মোট ({toBengaliDigits(groupTripCount)} ট্রিপ / {toBengaliDigits(group.trips.length)} সিঙ্গেল):
                          </td>
                          <td className="py-2 px-2.5 border-r border-[#bfdbfe] text-center tabular-nums">
                            {toBengaliDigits(groupTotals.seats)} সিট
                          </td>
                          <td className="py-2 px-2.5 border-r border-[#bfdbfe] text-right text-[#1e3a8a] tabular-nums whitespace-nowrap">
                            {formatTaka(groupTotals.seatCol)}
                          </td>
                          <td className="py-2 px-2.5 border-r border-[#bfdbfe] text-right text-[#1e3a8a] tabular-nums whitespace-nowrap">
                            {formatTaka(groupTotals.cargoCol)}
                          </td>
                          <td className="py-2 px-2.5 border-r border-[#bfdbfe] text-right text-[#1d4ed8] tabular-nums whitespace-nowrap">
                            {formatTaka(groupTotals.totalCol)}
                          </td>
                          <td colSpan={2} className="py-2 px-2.5 text-center text-[10px] text-slate-600">
                            সিট + মাল = মোট
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                  )}
                </div>
              );
            };

            const flatDownTotals = sortedDownTrips.reduce(
              (acc, sch) => {
                const fares = getScheduleFares(sch);
                acc.seats += sch.totalBookedSeats || 0;
                acc.seatCol += fares.seatCol;
                acc.cargoCol += fares.cargoCol;
                acc.totalCol += fares.totalCol;
                return acc;
              },
              { seats: 0, seatCol: 0, cargoCol: 0, totalCol: 0 }
            );

            return (
              <>
                {/* 1. UP Trips List (Grouped by Route, Drawer-collapsible in 'আপ ট্রিপ শিডিউল') */}
                {(subTab === 'up' || (subTab === 'all' && (directionTab === 'ALL' || directionTab === 'UP'))) && (
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-4 border-b-2 border-[#1e3a8a]">
                      <div className="flex items-center gap-2.5">
                        <span className="w-3.5 h-3.5 rounded-full bg-[#1e3a8a] shadow-xs" />
                        <h3 className="text-base sm:text-lg font-black text-slate-950 tracking-tight">
                          {subTab === 'up' ? 'আপ ট্রিপ রুট সমূহ (ক্লিক করে টেবিল খুলুন)' : '১. আপ ট্রিপ পূর্ণাঙ্গ তালিকা'}
                        </h3>
                        <span className="px-3 py-0.5 rounded-full text-xs font-black bg-[#1e3a8a] text-white">
                          {toBengaliDigits(countTransportTrips(upTrips).trips)} ট্রিপ ({toBengaliDigits(upTrips.length)} সিঙ্গেল)
                        </span>
                      </div>
                      {subTab === 'up' && upRouteGroups.length > 0 ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setAllUpRoutesDrawer(true)}
                            className="px-2.5 py-1 bg-[#eff6ff] hover:bg-[#dbeafe] text-[#1e3a8a] border border-[#bfdbfe] rounded-lg text-[11px] font-bold cursor-pointer"
                          >
                            সব রুট খুলুন
                          </button>
                          <button
                            type="button"
                            onClick={() => setAllUpRoutesDrawer(false)}
                            className="px-2.5 py-1 bg-[#f8fafc] hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-[11px] font-bold cursor-pointer"
                          >
                            সব বন্ধ করুন
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-500 font-semibold hidden sm:inline">
                          রুট অনুযায়ী ১ নং, ২ নং ও ছাড়ার সময় অনুযায়ী ক্রমানুসারে (১, ২, ৩...)
                        </span>
                      )}
                    </div>

                    {upRouteGroups.length === 0 ? (
                      <div className="py-10 text-center text-xs text-slate-400 bg-white rounded-2xl border border-slate-200">
                        কোনো আপ ট্রিপ শিডিউল পাওয়া যায়নি।
                      </div>
                    ) : (
                      upRouteGroups.map((group) => renderRouteTable(group, 'UP'))
                    )}
                  </div>
                )}

                {/* 2. DOWN Trips List (Single flat chronological table, Date ASC -> AM to PM, Top 1/2/3 proximity colors) */}
                {(subTab === 'down' || (subTab === 'all' && (directionTab === 'ALL' || directionTab === 'DOWN'))) && (
                  <div className="pt-1">
                    <div className="flex items-center justify-between pb-1.5 mb-3 border-b border-[#16a34a] dark:border-emerald-700">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#16a34a] shadow-xs shrink-0" />
                        <h3 className="text-sm sm:text-base font-black text-[#15803d] dark:text-[#34d399] tracking-tight">
                          {subTab === 'down'
                            ? 'ডাউন ট্রিপ তালিকা (তারিখ ও এ.এম–পি.এম সিরিয়াল)'
                            : '২. ডাউন ট্রিপ পূর্ণাঙ্গ তালিকা (সময়ানুক্রমিক সিরিয়াল)'}
                        </h3>
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-[#f0fdf4] dark:bg-emerald-950/50 text-[#15803d] dark:text-[#34d399] border border-[#bbf7d0] dark:border-emerald-800">
                          {toBengaliDigits(countTransportTrips(sortedDownTrips).trips)} ট্রিপ ({toBengaliDigits(sortedDownTrips.length)} সিঙ্গেল)
                        </span>
                      </div>
                      <span className="text-xs text-slate-500 font-semibold hidden sm:inline">
                        রুট নির্বিশেষে ছাড়ার সময় অনুযায়ী সিরিয়াল (শীর্ষ ৩টি আসন্ন ট্রিপ হাইলাইট)
                      </span>
                    </div>

                    {sortedDownTrips.length === 0 ? (
                      <div className="py-10 text-center text-xs text-slate-400 bg-white rounded-2xl border border-slate-200">
                        কোনো ডাউন ট্রিপ শিডিউল পাওয়া যায়নি।
                      </div>
                    ) : (
                      <div className="mb-6 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="bg-[#1d4ed8] border-b border-[#1e40af] text-white font-bold uppercase text-[11px]">
                                <th className="py-2.5 px-2.5 border-r border-blue-600/60 text-center w-12">সিরিয়াল</th>
                                <th className="py-2.5 px-2.5 border-r border-blue-600/60">রুট</th>
                                <th className="py-2.5 px-2.5 border-r border-blue-600/60">ট্রিপ নং</th>
                                <th className="py-2.5 px-2.5 border-r border-blue-600/60">ছাড়ার সময়</th>
                                <th className="py-2.5 px-2.5 border-r border-blue-600/60">গাড়ি নম্বর</th>
                                <th className="py-2.5 px-2.5 border-r border-blue-600/60">মালিকের নাম</th>
                                <th className="py-2.5 px-2.5 border-r border-blue-600/60">সুপারভাইজার</th>
                                <th className="py-2.5 px-2.5 border-r border-blue-600/60">ড্রাইভার</th>
                                <th className="py-2.5 px-2.5 border-r border-blue-600/60 text-center">সিট বুকিং</th>
                                <th className="py-2.5 px-2.5 border-r border-blue-600/60 text-right">সিট ভাড়া</th>
                                <th className="py-2.5 px-2.5 border-r border-blue-600/60 text-right">মালের ভাড়া</th>
                                <th className="py-2.5 px-2.5 border-r border-blue-600/60 text-right font-black">মোট টাকা</th>
                                <th className="py-2.5 px-2.5 border-r border-blue-600/60 text-center">সমন্বয়</th>
                                <th className="py-2.5 px-2.5 text-right">পদক্ষেপ</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200 font-medium">
                              {sortedDownTrips.map((sch, idx) => {
                                const booked = sch.totalBookedSeats || 0;
                                const effectiveCap = getEffectiveSeatCapacity(sch.seatCapacity, sch.hasEngineCoverSeats);
                                const percent = effectiveCap > 0 ? Math.round((booked / effectiveCap) * 100) : 0;
                                const fares = getScheduleFares(sch);
                                const proximityRank = downProximityMap.get(sch.id);
                                const proximityStyle = proximityRank
                                  ? getProximityMarkingStyle(proximityRank as 1 | 2 | 3)
                                  : null;

                                return (
                                  <tr
                                    key={sch.id}
                                    className="odd:bg-white even:bg-[#f1f5f9] text-slate-950 hover:bg-[#eff6ff] transition-colors"
                                  >
                                    <td className="py-2.5 px-2.5 border-r border-slate-200 text-center font-mono font-bold">
                                      {toBengaliDigits(idx + 1)}
                                    </td>
                                    <td className="py-2.5 px-2.5 border-r border-slate-200 font-bold whitespace-nowrap">
                                      {(() => {
                                        const shade = getRouteShadeStyle(sch.routeNumber, sch.routeName);
                                        return (
                                          <span
                                            className="inline-block px-2 py-0.5 rounded-md border text-[11px] font-bold"
                                            style={{
                                              background: shade.background,
                                              borderColor: shade.borderColor,
                                              color: shade.textColor,
                                              boxShadow: shade.badgeShadow,
                                            }}
                                          >
                                            {formatCompactRouteDisplay(sch.routeNumber, sch.routeName)}
                                          </span>
                                        );
                                      })()}
                                    </td>
                                    <td className="py-2.5 px-2.5 border-r border-slate-200 font-mono font-bold">
                                      {sch.tripNo}
                                    </td>
                                    <td className="py-2.5 px-2.5 border-r border-slate-200">
                                      <span className="font-bold text-xs px-2 py-0.5 rounded bg-white/80 dark:bg-[#0b162c] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-[#274377] font-mono whitespace-nowrap">
                                        {formatTime12Hour(sch.departureTime)}
                                      </span>
                                      {proximityRank && proximityStyle && (
                                        <span
                                          className="inline-block mt-1 px-1.5 py-0.5 rounded border text-[10px] font-extrabold"
                                          style={{
                                            background: proximityStyle.badgeBackground,
                                            color: proximityStyle.badgeTextColor,
                                            borderColor: proximityStyle.borderColor,
                                          }}
                                        >
                                          আসন্ন #{toBengaliDigits(proximityRank)}
                                        </span>
                                      )}
                                      <span className="text-[10px] opacity-80 block font-normal mt-0.5">
                                        {formatBengaliDate(sch.date)}
                                      </span>
                                    </td>
                                    <td className="py-2.5 px-2.5 border-r border-slate-200 font-bold">
                                      {!sch.vehicleId || sch.vehicleRegNo === 'অনির্ধারিত' ? (
                                        <div className="space-y-0.5">
                                          <div className="text-amber-700 font-extrabold">অনির্ধারিত</div>
                                          {canManageTrips && (
                                            <button
                                              type="button"
                                              onClick={() => handleOpenEdit(sch)}
                                              className="text-[10px] font-bold text-[#1d4ed8] hover:underline cursor-pointer"
                                            >
                                              + গাড়ি যুক্ত করুন
                                            </button>
                                          )}
                                        </div>
                                      ) : (
                                        <>
                                          <div>{sch.vehicleRegNo}</div>
                                          <span className="text-[10px] opacity-80 font-normal">
                                            {toBengaliDigits(effectiveCap)} সিট · ৳{toBengaliDigits(sch.fare)}
                                          </span>
                                        </>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-2.5 border-r border-slate-200">
                                      {sch.vehicleOwnerName || 'সাধারণ'}
                                    </td>
                                    <td className="py-2.5 px-2.5 border-r border-slate-200">
                                      <div>{sch.supervisor || 'অনির্ধারিত'}</div>
                                      {sch.supervisorPhone && (
                                        <div className="text-[10px] opacity-80">{sch.supervisorPhone}</div>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-2.5 border-r border-slate-200">
                                      {sch.driver || 'অনির্ধারিত'}
                                    </td>
                                    <td className="py-2.5 px-2.5 border-r border-slate-200 text-center">
                                      <div className="font-bold">
                                        {toBengaliDigits(booked)}/{toBengaliDigits(effectiveCap)}
                                      </div>
                                      <div className="text-[10px] opacity-80 font-semibold">
                                        {toBengaliDigits(percent)}% পূর্ণ
                                      </div>
                                    </td>
                                    <td className="py-2.5 px-2.5 border-r border-slate-200 text-right font-bold tabular-nums whitespace-nowrap">
                                      {formatTaka(fares.seatCol)}
                                    </td>
                                    <td className="py-2.5 px-2.5 border-r border-slate-200 text-right font-bold tabular-nums whitespace-nowrap">
                                      {formatTaka(fares.cargoCol)}
                                    </td>
                                    <td className="py-2.5 px-2.5 border-r border-slate-200 text-right font-black tabular-nums whitespace-nowrap">
                                      {formatTaka(fares.totalCol)}
                                    </td>
                                    <td className="py-2.5 px-2.5 border-r border-slate-200 text-center">
                                      {sch.linkedTripId ? (
                                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-white/80 dark:bg-[#0b162c] text-[#1e3a8a] dark:text-[#93c5fd] border border-slate-300 dark:border-[#274377] inline-flex items-center gap-1">
                                          <ArrowRight className="w-3 h-3" />
                                          <span>ফিরতি ডাউন</span>
                                        </span>
                                      ) : (
                                        <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-white/80 dark:bg-[#0b162c] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-[#274377]">
                                          স্বতন্ত্র ডাউন
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-2.5 text-right">
                                      <div className="flex items-center justify-end gap-1.5">
                                        {canBookSeats && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              if (onSelectTripForBooking) onSelectTripForBooking(sch.id, sch.direction);
                                            }}
                                            className="px-2.5 py-1 bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded text-[11px] font-bold shadow-xs cursor-pointer inline-flex items-center gap-1"
                                          >
                                            <Armchair className="w-3 h-3" />
                                            <span>বুকিং</span>
                                          </button>
                                        )}
                                        {canManageTrips && (
                                          <>
                                            <button
                                              type="button"
                                              onClick={() => handleOpenEdit(sch)}
                                              className="p-1 text-[#1d4ed8] hover:bg-[#eff6ff] rounded transition-colors cursor-pointer"
                                              title="এডিট"
                                            >
                                              <Edit3 className="w-3.5 h-3.5" />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => handleDeleteTrip(sch)}
                                              className="p-1 text-[#1e3a8a] hover:bg-[#1e3a8a] hover:text-white rounded transition-colors cursor-pointer"
                                              title="মুছে ফেলুন"
                                            >
                                              <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                          </>
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                            <tfoot className="bg-[#eff6ff] border-t-2 border-[#bfdbfe] font-black text-xs text-[#1e3a8a]">
                              <tr>
                                <td colSpan={8} className="py-2 px-3 border-r border-[#bfdbfe] text-right">
                                  ডাউন সর্বমোট ({toBengaliDigits(countTransportTrips(sortedDownTrips).trips)} ট্রিপ / {toBengaliDigits(sortedDownTrips.length)} সিঙ্গেল):
                                </td>
                                <td className="py-2 px-2.5 border-r border-[#bfdbfe] text-center tabular-nums">
                                  {toBengaliDigits(flatDownTotals.seats)} সিট
                                </td>
                                <td className="py-2 px-2.5 border-r border-[#bfdbfe] text-right text-[#1e3a8a] tabular-nums whitespace-nowrap">
                                  {formatTaka(flatDownTotals.seatCol)}
                                </td>
                                <td className="py-2 px-2.5 border-r border-[#bfdbfe] text-right text-[#1e3a8a] tabular-nums whitespace-nowrap">
                                  {formatTaka(flatDownTotals.cargoCol)}
                                </td>
                                <td className="py-2 px-2.5 border-r border-[#bfdbfe] text-right text-[#1d4ed8] tabular-nums whitespace-nowrap">
                                  {formatTaka(flatDownTotals.totalCol)}
                                </td>
                                <td colSpan={2} className="py-2 px-2.5 text-center text-[10px] text-slate-600">
                                  সিট + মাল = মোট
                                </td>
                              </tr>
                            </tfoot>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </>
            );
          })()}
        </div>
      ) : (
        /* CARD VIEW */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.length === 0 ? (
            <div className="col-span-full py-16 text-center bg-white rounded-3xl border border-dashed border-slate-300 text-xs text-slate-400">
              নির্বাচিত ফিল্টারে কোনো ট্রিপ শিডিউল পাওয়া যায়নি।
            </div>
          ) : (
            filtered.map((sch) => {
              const booked = sch.totalBookedSeats || 0;
              const effectiveCap = getEffectiveSeatCapacity(sch.seatCapacity, sch.hasEngineCoverSeats);
              const percent = effectiveCap > 0 ? Math.round((booked / effectiveCap) * 100) : 0;

              return (
                <div
                  key={sch.id}
                  className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 hover:shadow-md transition-all relative overflow-hidden flex flex-col justify-between"
                >
                  <div>
                    {/* Top Header of Card */}
                    <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-9 h-9 rounded-2xl font-black text-xs flex items-center justify-center text-white ${
                            sch.direction === 'UP' ? 'bg-[#1e3a8a]' : 'bg-[#1d4ed8]'
                          }`}
                        >
                          {sch.direction}
                        </span>
                        <div>
                          <div className="flex items-center gap-1.5">
                            <h4 className="font-bold text-sm text-slate-900">{sch.tripNo}</h4>
                            {sch.direction === 'UP' && sch.tripSequenceLabel && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-[#eff6ff] text-[#1e3a8a] border border-[#bfdbfe]">
                                {sch.tripSequenceLabel}
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] text-slate-400">তারিখ: {formatBengaliDate(sch.date)}</span>
                        </div>
                      </div>

                      <div className="text-right">
                        <span className="inline-flex items-center gap-1 px-3 py-1 bg-[#eff6ff] text-[#1d4ed8] text-xs font-bold rounded-xl border border-[#bfdbfe]">
                          <Clock className="w-3 h-3 text-[#1d4ed8]" />
                          <span>{formatTime12Hour(sch.departureTime)}</span>
                        </span>
                      </div>
                    </div>

                    {/* Details Body */}
                    <div className="py-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500">গাড়ি নম্বর:</span>
                        {!sch.vehicleId || sch.vehicleRegNo === 'অনির্ধারিত' ? (
                          <div className="flex items-center gap-2">
                            <span className="font-black text-amber-700">অনির্ধারিত</span>
                            {canManageTrips && (
                              <button
                                type="button"
                                onClick={() => handleOpenEdit(sch)}
                                className="text-[11px] font-bold text-[#1d4ed8] hover:underline cursor-pointer"
                              >
                                + যুক্ত করুন
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="font-black text-slate-900">{sch.vehicleRegNo}</span>
                        )}
                      </div>

                      {sch.vehicleOwnerName && (
                        <div className="flex items-center justify-between">
                          <span className="text-slate-500">গাড়ির মালিক:</span>
                          <span className="font-semibold text-slate-800">{sch.vehicleOwnerName}</span>
                        </div>
                      )}

                      <div className="flex items-center justify-between">
                        <span className="text-slate-500">রুট:</span>
                        <span className="font-semibold text-slate-700 truncate max-w-[190px]">
                          {formatCompactRouteDisplay(sch.routeNumber, sch.routeName)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-slate-500">সুপারভাইজার:</span>
                        <span className="font-medium text-slate-800">
                          {sch.supervisor} {sch.supervisorPhone ? `(${sch.supervisorPhone})` : ''}
                        </span>
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-slate-500">টিকিট হার:</span>
                        <span className="font-bold text-slate-800">{formatTaka(sch.fare)}</span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5 pt-1 text-[11px]">
                        {(() => {
                          const fares = getScheduleFares(sch);
                          return (
                            <>
                              <div className="bg-[#f8fafc] border border-slate-200 rounded-lg px-2 py-1 text-center">
                                <span className="block text-[9.5px] text-slate-600">সিট ভাড়া</span>
                                <strong className="text-[#1e3a8a] font-bold tabular-nums">{formatTaka(fares.seatCol)}</strong>
                              </div>
                              <div className="bg-[#f8fafc] border border-slate-200 rounded-lg px-2 py-1 text-center">
                                <span className="block text-[9.5px] text-slate-600">মালের ভাড়া</span>
                                <strong className="text-[#1e3a8a] font-bold tabular-nums">{formatTaka(fares.cargoCol)}</strong>
                              </div>
                              <div className="bg-[#eff6ff] border border-[#bfdbfe] rounded-lg px-2 py-1 text-center">
                                <span className="block text-[9.5px] text-[#1d4ed8]">মোট টাকা</span>
                                <strong className="text-[#1d4ed8] font-black tabular-nums">{formatTaka(fares.totalCol)}</strong>
                              </div>
                            </>
                          );
                        })()}
                      </div>

                      {/* Return Trip / Round Trip Status Banner */}
                      {sch.direction === 'UP' && !sch.returnTripCreated && (
                        <div className="flex items-center justify-between p-2.5 bg-[#f8fafc] rounded-2xl border border-slate-200">
                          <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#1e3a8a]">
                            <span>ফিরতি বাকি (ঢাকায় আসা)</span>
                          </div>
                          {canManageTrips && (
                            <button
                              type="button"
                              onClick={() => handleOpenReturnModal(sch)}
                              className="text-[#dc2626] hover:text-[#b91c1c] bg-transparent border-0 shadow-none text-[11px] font-black cursor-pointer flex items-center gap-1 transition-colors hover:underline"
                            >
                              <span>➔ ফিরতি ট্রিপ</span>
                            </button>
                          )}
                        </div>
                      )}

                      {sch.direction === 'UP' && sch.returnTripCreated && (
                        <div className="flex items-center gap-1.5 p-2 bg-[#eff6ff] text-[#1d4ed8] rounded-2xl text-[11px] font-bold border border-[#bfdbfe]">
                          <CheckCircle className="w-3.5 h-3.5 text-[#1d4ed8]" />
                          <span>১টি পূর্ণাঙ্গ রাউন্ড ট্রিপ সম্পন্ন (আপ + ফিরতি ডাউন)</span>
                        </div>
                      )}

                      {sch.direction === 'DOWN' && sch.linkedTripId && (
                        <div className="flex items-center gap-1.5 p-2 bg-[#f8fafc] text-[#1e3a8a] rounded-2xl text-[11px] font-bold border border-slate-200">
                          <ArrowRight className="w-3.5 h-3.5 text-[#1d4ed8]" />
                          <span>ফিরতি ডাউন ট্রিপ (পূর্ণাঙ্গ ট্রিপের অংশ)</span>
                        </div>
                      )}

                      {sch.isNightHold && (
                        <div className="flex items-center gap-1.5 p-2 bg-[#1e3a8a] text-white rounded-2xl text-[11px] font-semibold">
                          <Moon className="w-3.5 h-3.5 text-[#93c5fd]" />
                          <span>রাত্রীকালীন হোল্ড ট্রিপ</span>
                        </div>
                      )}
                    </div>

                    {/* Capacity Progress */}
                    <div className="pt-2 border-t border-slate-200">
                      <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1">
                        <span>
                          বুকড: <strong>{toBengaliDigits(booked)}</strong>/{toBengaliDigits(effectiveCap)} সিট
                        </span>
                        <span className="font-semibold">{toBengaliDigits(percent)}% পূর্ণ</span>
                      </div>
                      <div className="w-full bg-[#eff6ff] h-2 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            percent > 80 ? 'bg-[#1e3a8a]' : 'bg-[#1d4ed8]'
                          }`}
                          style={{ width: `${percent}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="mt-4 pt-3 border-t border-slate-200 flex items-center justify-between gap-2">
                    {canManageTrips && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(sch)}
                          className="px-2.5 py-1.5 text-[#1e3a8a] bg-[#f8fafc] hover:bg-[#eff6ff] border border-slate-200 rounded-xl transition-colors text-xs font-semibold flex items-center gap-1 cursor-pointer"
                          title="ট্রিপ তথ্য পরিবর্তন করুন"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-[#1d4ed8]" />
                          <span>এডিট</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteTrip(sch)}
                          className="p-1.5 text-[#1e3a8a] hover:bg-[#1e3a8a] hover:text-white rounded-xl transition-colors text-xs font-semibold flex items-center gap-1 cursor-pointer"
                          title="ট্রিপ মুছে ফেলুন"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    {canBookSeats ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (onSelectTripForBooking) {
                            onSelectTripForBooking(sch.id, sch.direction);
                          }
                        }}
                        className="flex-1 py-2 px-3 bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-xl text-xs font-bold shadow-xs hover:shadow-md transition-all flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Armchair className="w-3.5 h-3.5" />
                        <span>সিট বুকিং</span>
                      </button>
                    ) : (
                      <span className="flex-1 text-center py-1.5 px-3 bg-[#f8fafc] border border-slate-200 rounded-xl text-[11px] font-bold text-slate-600">
                        ভিউ-ওনলি মোড
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Return Trip Quick Modal (ফিরতি ট্রিপ তৈরি) */}
      {returnModalTrip && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-lg w-full max-h-[92dvh] sm:max-h-[88dvh] shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="shrink-0 px-4 py-3 bg-[#1d4ed8] text-white flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-black text-white truncate">
                  ফিরতি ট্রিপ তৈরি (ডাউন ট্রিপ)
                </h3>
                <p className="text-[11px] text-[#dbeafe] mt-0.5 truncate">
                  গাড়ি: <strong className="text-white font-mono">{returnModalTrip.vehicleRegNo}</strong> · আপ ট্রিপ: {returnModalTrip.tripNo} ({stripRouteNumberPrefix(returnModalTrip.routeName)})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReturnModalTrip(null)}
                className="text-[#dbeafe] hover:text-white hover:bg-white/15 p-1.5 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateReturnTrip} className="flex-1 flex flex-col min-h-0 overflow-hidden">
              <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-3.5 text-slate-900">
                {/* 1. Return Route Selector */}
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    ১. ফিরতি রুট নির্বাচন করুন (রুট নং অনুযায়ী) *
                  </label>
                  {routesList.filter((r) => r.status === 'active').length > 0 ? (
                    <select
                      value={returnRouteId}
                      onChange={(e) => {
                        setReturnRouteId(e.target.value);
                      }}
                      className="w-full px-3 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                      required
                    >
                      <option value="">রুট নির্বাচন করুন</option>
                      {routesList.some((r) => r.status === 'active' && r.direction === 'DOWN') && (
                        <optgroup label="ডাউন রুটসমূহ (ঢাকা ➜ মাদারীপুর)">
                          {routesList
                            .filter((r) => r.status === 'active' && r.direction === 'DOWN')
                            .map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.routeNumber ? `${toBengaliDigits(r.routeNumber)} নং রুট — ` : ''}{stripRouteNumberPrefix(r.name)} {r.baseFare ? `(গাড়ি ভাড়া: ৳${toBengaliDigits(r.baseFare)})` : ''}
                              </option>
                            ))}
                        </optgroup>
                      )}
                      {routesList.some((r) => r.status === 'active' && r.direction !== 'DOWN') && (
                        <optgroup label="অন্যান্য সক্রিয় রুট (রুট পরিবর্তন হলে)">
                          {routesList
                            .filter((r) => r.status === 'active' && r.direction !== 'DOWN')
                            .map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.routeNumber ? `${toBengaliDigits(r.routeNumber)} নং রুট — ` : ''}{stripRouteNumberPrefix(r.name)} ({r.direction === 'UP' ? 'আপ' : r.direction})
                              </option>
                            ))}
                        </optgroup>
                      )}
                    </select>
                  ) : (
                    <div className="p-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-[11px] text-[#1e3a8a]">
                      কোনো ডাউন রুট পাওয়া যায়নি; রুট ম্যানেজমেন্ট থেকে রুট যোগ করুন।
                    </div>
                  )}
                </div>

                {/* 2. Return Date with Calendar & Quick Day Buttons */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-[#1d4ed8]" />
                      <span>২. ফিরতি ট্রিপের তারিখ *</span>
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setReturnDate(getTodayDhakaDate())}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border transition-colors cursor-pointer ${
                          returnDate === getTodayDhakaDate()
                            ? 'bg-[#1d4ed8] text-white border-[#1d4ed8]'
                            : 'bg-[#f8fafc] text-slate-700 border-slate-200 hover:bg-[#eff6ff]'
                        }`}
                      >
                        আজকে
                      </button>
                      <button
                        type="button"
                        onClick={() => setReturnDate(addDaysToDateStr(getTodayDhakaDate(), 1))}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border transition-colors cursor-pointer ${
                          returnDate === addDaysToDateStr(getTodayDhakaDate(), 1)
                            ? 'bg-[#1d4ed8] text-white border-[#1d4ed8]'
                            : 'bg-[#f8fafc] text-slate-700 border-slate-200 hover:bg-[#eff6ff]'
                        }`}
                      >
                        আগামীকাল
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 bg-[#f8fafc] px-3 py-2 rounded-xl border border-slate-200">
                    <Calendar className="w-4 h-4 text-[#1d4ed8] shrink-0" />
                    <DateInput
                      value={returnDate}
                      onChange={(e) => setReturnDate(e.target.value)}
                      className="w-full bg-transparent text-xs font-bold text-slate-900 outline-none cursor-pointer"
                      required
                    />
                  </div>
                </div>

                {/* 3. Departure Time with Digital Clock */}
                <DigitalClockPicker
                  value={returnTime}
                  onChange={setReturnTime}
                  label="৩. ফিরতি ছাড়ার সময় ও তারিখ নির্ধারণের ঘড়ি"
                />

                {/* 4. Supervisor & Driver */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      সুপারভাইজার
                    </label>
                    {supervisorsList.length > 0 ? (
                      <select
                        value={returnSupervisor}
                        onChange={(e) => setReturnSupervisor(e.target.value)}
                        className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:bg-white focus:ring-1 focus:ring-[#1d4ed8]"
                      >
                        <option value="">সুপারভাইজার নির্বাচন করুন</option>
                        {supervisorsList.map((sup) => (
                          <option key={sup.id} value={sup.name}>
                            {sup.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={returnSupervisor}
                        onChange={(e) => setReturnSupervisor(e.target.value)}
                        className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:bg-white"
                        placeholder="সুপারভাইজারের নাম"
                        required
                      />
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      ড্রাইভার
                    </label>
                    {driversList.length > 0 ? (
                      <select
                        value={returnDriver}
                        onChange={(e) => setReturnDriver(e.target.value)}
                        className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:bg-white focus:ring-1 focus:ring-[#1d4ed8]"
                      >
                        <option value="">ড্রাইভার নির্বাচন করুন</option>
                        {driversList.map((drv) => (
                          <option key={drv.id} value={drv.name}>
                            {drv.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={returnDriver}
                        onChange={(e) => setReturnDriver(e.target.value)}
                        className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:bg-white"
                        placeholder="ড্রাইভারের নাম"
                      />
                    )}
                  </div>
                </div>

                <div className="bg-[#eff6ff] p-3 rounded-xl border border-[#bfdbfe] text-xs text-[#1e3a8a] space-y-1">
                  <div className="font-bold">১টি পূর্ণাঙ্গ ট্রিপ হিসাব</div>
                  <p className="text-[11px] text-[#1d4ed8]">
                    এই ডাউন ট্রিপটি তৈরি হলে পূর্ববর্তী আপ ট্রিপের সাথে সংযুক্ত হয়ে যাবে এবং ওই গাড়ির ১টি পূর্ণাঙ্গ ট্রিপ হিসেবে কাউন্ট হবে।
                  </p>
                </div>
              </div>

              <div className="shrink-0 px-4 py-3 bg-[#f8fafc] border-t border-slate-200 flex items-center justify-end gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  onClick={() => setReturnModalTrip(null)}
                  className="px-4 py-2.5 min-h-[44px] bg-white hover:bg-[#eff6ff] border border-slate-200 rounded-xl text-xs text-[#1e3a8a] font-bold cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={creatingReturn}
                  className="flex-1 sm:flex-none px-5 py-2.5 min-h-[44px] bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-xl text-xs font-black shadow-md transition-all cursor-pointer flex items-center justify-center gap-1.5"
                >
                  {creatingReturn ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>তৈরি হচ্ছে...</span>
                    </>
                  ) : (
                    <>
                      <span>ফিরতি ট্রিপ তৈরি ও বুকিং শুরু</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Schedule Modal (Using DigitalClockPicker!) */}
      {editingSchedule && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-lg w-full max-h-[92dvh] sm:max-h-[88dvh] shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="shrink-0 px-4 py-3 bg-[#1d4ed8] text-white flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-white truncate">
                  ট্রিপ তথ্য পরিবর্তন ({editingSchedule.tripNo})
                </h3>
                <p className="text-[11px] text-[#dbeafe] truncate">
                  পরিবর্তনটি পরিবর্তনের ইতিহাসে (Audit Log) সংরক্ষিত হবে
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingSchedule(null)}
                className="p-1.5 text-[#dbeafe] hover:text-white hover:bg-white/15 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="flex-1 flex flex-col min-h-0 overflow-hidden">
              <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-3.5 text-slate-900">
                {editError && (
                  <div className="p-2.5 bg-red-50 border border-red-200 rounded-xl text-xs font-bold text-red-700">
                    {editError}
                  </div>
                )}

                {!editingSchedule.vehicleId && (
                  <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-xs font-bold text-amber-900">
                    এই ট্রিপে এখনো গাড়ি নম্বর যুক্ত হয়নি। নিচ থেকে গাড়ি নম্বর নির্বাচন করে সংরক্ষণ করুন।
                  </div>
                )}

                {/* Auto Digital Clock Picker Component */}
                <DigitalClockPicker
                  value={editTime}
                  onChange={setEditTime}
                  label="ছাড়ার সময় নির্ধারণ (অটো ডিজিটাল ঘড়ি)"
                />

                {/* Vehicle Selector */}
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1 flex items-center gap-1.5">
                    <Bus className="w-3.5 h-3.5 text-[#1d4ed8]" />
                    <span>গাড়ি নাম্বার</span>
                  </label>
                  <select
                    value={editVehicleId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setEditVehicleId(nextId);
                      const veh = vehicles.find((v) => v.id === nextId);
                      if (veh?.driverName) {
                        setEditDriver(veh.driverName);
                      }
                    }}
                    className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:bg-white focus:ring-1 focus:ring-[#1d4ed8]"
                  >
                    <option value="">-- গাড়ি অনির্ধারিত (পরে যুক্ত হবে) --</option>
                    {vehicles
                      .filter((v) => v.status === 'active' || v.id === editVehicleId)
                      .map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.regNo} ({toBengaliDigits(getEffectiveSeatCapacity(v.seatCapacity, v.hasEngineCoverSeats))} সিট)
                        </option>
                      ))}
                  </select>
                </div>

                {routesList.filter((r) => r.status === 'active').length > 0 && (
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">রুট পরিবর্তন</label>
                    <select
                      value={routesList.some((r) => r.status === 'active' && r.id === editRouteId) ? editRouteId : ''}
                      onChange={(e) => setEditRouteId(e.target.value)}
                      className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:bg-white focus:ring-1 focus:ring-[#1d4ed8]"
                    >
                      <option value="">
                        বর্তমান রুট ({stripRouteNumberPrefix(editingSchedule.routeName)}
                        {editingSchedule.routeId && !routesList.some((r) => r.id === editingSchedule.routeId)
                          ? ' — ডিলিটকৃত রুট'
                          : ''}
                        )
                      </option>
                      {routesList
                        .filter((r) => r.status === 'active')
                        .map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.routeNumber ? `${toBengaliDigits(r.routeNumber)} নং রুট — ` : ''}{stripRouteNumberPrefix(r.name)} ({r.direction === 'UP' ? 'আপ' : 'ডাউন'})
                          </option>
                        ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">সুপারভাইজার</label>
                    {supervisorsList.length > 0 ? (
                      <select
                        value={editSupervisor ?? ''}
                        onChange={(e) => setEditSupervisor(e.target.value)}
                        className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:bg-white focus:ring-1 focus:ring-[#1d4ed8]"
                        required
                      >
                        <option value="">সুপারভাইজার নির্বাচন করুন</option>
                        {editSupervisor &&
                          !supervisorsList.some((sup) => sup.name === editSupervisor) && (
                            <option value={editSupervisor}>{editSupervisor}</option>
                          )}
                        {supervisorsList.map((sup) => (
                          <option key={sup.id} value={sup.name}>
                            {sup.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={editSupervisor ?? ''}
                        onChange={(e) => setEditSupervisor(e.target.value)}
                        className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 outline-none focus:bg-white"
                        required
                      />
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">ড্রাইভার</label>
                    {driversList.length > 0 ? (
                      <select
                        value={editDriver ?? ''}
                        onChange={(e) => setEditDriver(e.target.value)}
                        className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:bg-white focus:ring-1 focus:ring-[#1d4ed8]"
                      >
                        <option value="">-- ড্রাইভার (ঐচ্ছিক) --</option>
                        {editDriver &&
                          !driversList.some((drv) => drv.name === editDriver) && (
                            <option value={editDriver}>{editDriver}</option>
                          )}
                        {driversList.map((drv) => (
                          <option key={drv.id} value={drv.name}>
                            {drv.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={editDriver ?? ''}
                        onChange={(e) => setEditDriver(e.target.value)}
                        placeholder="ড্রাইভারের নাম"
                        className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 outline-none focus:bg-white"
                      />
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">ভাড়া (৳)</label>
                  <input
                    type="number"
                    value={editFare ?? ''}
                    onChange={(e) => setEditFare(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-bold outline-none focus:bg-white focus:ring-1 focus:ring-[#1d4ed8]"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    পরিবর্তনের কারণ (কাউন্টারদের সতর্কতা দেখাতে)
                  </label>
                  <textarea
                    value={editReason ?? ''}
                    onChange={(e) => setEditReason(e.target.value)}
                    placeholder="যেমন: ট্রাফিক জ্যাম বা যান্ত্রিক কারণে সময় পরিবর্তন করা হয়েছে।"
                    className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 outline-none focus:bg-white focus:ring-1 focus:ring-[#1d4ed8]"
                    rows={2}
                  />
                </div>
              </div>

              <div className="shrink-0 px-4 py-3 bg-[#f8fafc] border-t border-slate-200 flex items-center justify-end gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  onClick={() => setEditingSchedule(null)}
                  className="px-4 py-2.5 min-h-[44px] bg-white hover:bg-[#eff6ff] border border-slate-200 rounded-xl text-xs text-[#1e3a8a] font-bold cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  className="flex-1 sm:flex-none px-5 py-2.5 min-h-[44px] bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-xl text-xs font-bold shadow-md cursor-pointer"
                >
                  সংরক্ষণ করুন
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      </div>

      {/* PDF & Printable Table-Only Report Modal */}
      {showReportModal ? (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-6xl w-full max-h-[92dvh] sm:max-h-[90dvh] shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="shrink-0 px-4 py-3 bg-[#1d4ed8] text-white flex flex-wrap items-center justify-between gap-2 print:hidden">
              <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                <Printer className="w-4 h-4 text-[#93c5fd]" />
                <span>দৈনিক ট্রিপ ও ফিরতি লগ — শুধু টেবিল প্রিভিউ</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="p-1.5 text-[#dbeafe] hover:text-white hover:bg-white/15 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain p-4">
              {renderPrintableTripReport()}
            </div>

            <div className="shrink-0 px-4 py-3 bg-[#f8fafc] border-t border-slate-200 flex flex-wrap items-center justify-end gap-2 print:hidden pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="px-4 py-2 min-h-[44px] bg-white hover:bg-[#eff6ff] border border-slate-200 text-[#1e3a8a] rounded-xl text-xs font-bold cursor-pointer"
              >
                বন্ধ
              </button>
              <button
                type="button"
                onClick={() => downloadDailyTripsPDF(schedules, dateMode === 'single' ? date : `${startDate}_to_${endDate}`)}
                className="px-4 py-2 min-h-[44px] bg-[#1e3a8a] hover:bg-[#1e40af] text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer flex items-center gap-1.5"
              >
                <Download className="w-4 h-4 text-[#93c5fd]" />
                <span>টেবিল PDF</span>
              </button>
              <button
                type="button"
                onClick={handlePrint}
                className="px-4 py-2 min-h-[44px] bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-xl text-xs font-bold shadow-md cursor-pointer flex items-center gap-1.5"
              >
                <Printer className="w-4 h-4" />
                <span>শুধু টেবিল প্রিন্ট</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="hidden print:block">
          {renderPrintableTripReport()}
        </div>
      )}

      {/* Forward Yesterday's UP Trips Modal */}
      <ForwardUpTripsModal
        isOpen={showForwardModal}
        defaultTargetDate={dateMode === 'single' ? date : getTodayDhakaDate()}
        onClose={() => setShowForwardModal(false)}
        onForwarded={async (targetDate, createdCount) => {
          setDateMode('single');
          setDate(targetDate);
          setDirectionTab('ALL');
          setActionSuccessMsg(
            `সফল! ${formatBengaliDate(targetDate)} তারিখের জন্য ${toBengaliDigits(createdCount)}টি আপ ট্রিপ ফরোয়ার্ড করে যুক্ত করা হয়েছে।`
          );
          await fetchSchedules();
        }}
      />

      {/* Owner WhatsApp Reporting Modal */}
      <OwnerWhatsAppModal
        isOpen={showWhatsAppModal}
        onClose={() => setShowWhatsAppModal(false)}
        companyName={user?.company?.name || 'কাউন্টার টিকেটিং'}
        reportTitle="দৈনিক ট্রিপ ও ফিরতি লগ"
        dateLabel={
          dateMode === 'single'
            ? formatBengaliDate(date)
            : `${formatBengaliDate(startDate)} হতে ${formatBengaliDate(endDate)}`
        }
        items={whatsappOwnerItems}
      />

      {/* Single Trip Delete Confirmation Modal */}
      {deleteTargetSchedule && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 bg-[#be123c] text-white flex items-center justify-between gap-2">
              <h3 className="text-sm font-black flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-rose-200" />
                <span>ট্রিপ শিডিউল মুছে ফেলা নিশ্চিত করুন</span>
              </h3>
              <button
                type="button"
                onClick={() => !deletingTrip && setDeleteTargetSchedule(null)}
                className="p-1 text-rose-100 hover:text-white hover:bg-white/15 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs text-slate-800">
              <div className="p-3 bg-[#f8fafc] border border-slate-200 rounded-xl space-y-1">
                <div className="font-black text-slate-900 text-sm">
                  {deleteTargetSchedule.tripNo} ({deleteTargetSchedule.direction === 'UP' ? 'আপ ট্রিপ' : 'ডাউন ট্রিপ'})
                </div>
                <div>তারিখ: <strong>{formatBengaliDate(deleteTargetSchedule.date)}</strong> · সময়: <strong>{formatTime12Hour(deleteTargetSchedule.departureTime)}</strong></div>
                <div>গাড়ি: <strong>{deleteTargetSchedule.vehicleRegNo}</strong> · রুট: <strong>{stripRouteNumberPrefix(deleteTargetSchedule.routeName)}</strong></div>
              </div>

              {(deleteTargetSchedule.totalBookedSeats || 0) > 0 && (
                <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 font-bold text-[11px] flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    এই ট্রিপে ইতিমধ্যে {toBengaliDigits(deleteTargetSchedule.totalBookedSeats)}টি সিট বুকিং রয়েছে।
                  </span>
                </div>
              )}

              <label className="flex items-center gap-2 p-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={deleteWithBookings}
                  onChange={(e) => setDeleteWithBookings(e.target.checked)}
                  className="w-4 h-4 accent-[#be123c] rounded"
                />
                <span>বুকিং থাকলেও ট্রিপ ও সংযুক্ত বুকিং একসাথে মুছুন (ফোর্স ডিলিট)</span>
              </label>

              {deleteModalError && (
                <div className="p-2.5 bg-red-50 border border-red-200 rounded-xl text-red-700 font-bold">
                  {deleteModalError}
                </div>
              )}
            </div>

            <div className="px-4 py-3 bg-[#f8fafc] border-t border-slate-200 flex items-center justify-end gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <button
                type="button"
                onClick={() => setDeleteTargetSchedule(null)}
                disabled={deletingTrip}
                className="px-4 py-2 min-h-[42px] bg-white hover:bg-slate-100 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteTrip}
                disabled={deletingTrip}
                className="px-4 py-2 min-h-[42px] bg-[#be123c] hover:bg-[#9f1239] text-white rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deletingTrip ? 'মুছে ফেলা হচ্ছে...' : 'স্থায়ীভাবে মুছুন'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Date-Cutoff Trip Purge Modal */}
      <PurgeTripsModal
        isOpen={showPurgeModal}
        initialCutoffDate="2026-12-03"
        onClose={() => setShowPurgeModal(false)}
        onPurged={async (summary) => {
          setActionSuccessMsg(
            `সফল! ${formatBengaliDate(summary.cutoffDate)} তারিখ পর্যন্ত মোট ${toBengaliDigits(summary.deletedSchedules)}টি ট্রিপ (আপ: ${toBengaliDigits(summary.upTrips)}, ডাউন: ${toBengaliDigits(summary.downTrips)}) ও ${toBengaliDigits(summary.bookings)}টি বুকিং মুছে ফেলা হয়েছে। পরবর্তী তারিখের ${toBengaliDigits(summary.preservedAfterCount)}টি ট্রিপ সম্পূর্ণ অক্ষত রয়েছে।`
          );
          await fetchSchedules();
        }}
      />
    </div>
  );
};
