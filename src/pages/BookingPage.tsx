import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
import { useRealtime } from '../context/RealtimeContext.tsx';
import { api } from '../services/api.ts';
import type { Schedule, Booking, Counter, CounterDepartureLog, RouteItem } from '../types/index.ts';
import { SeatMap } from '../components/SeatMap.tsx';
import { TripAlertBanner } from '../components/TripAlertBanner.tsx';
import { ThermalTicketModal } from '../components/ThermalTicketModal.tsx';
import { CounterDepartureNowModal } from '../components/CounterDepartureNowModal.tsx';
import { DateInput } from '../components/DateInput.tsx';
import { useDataSync } from '../hooks/useDataSync.ts';
import {
  addMinutesToClock12H,
  computeCounterBookingTimingStats,
} from '../utils/departureTiming.ts';
import {
  formatTaka,
  toBengaliDigits,
  getTodayDhakaDate,
  formatBengaliDate,
  formatTime12Hour,
  getNowDhakaTime12h,
} from '../utils/formatters.ts';
import {
  groupSchedulesByRouteNumber,
  getBookingFareParts,
  getBookingTicketPrintParts,
  formatCompactRouteDisplay,
  stripRouteNumberPrefix,
  parseDepartureTimeToMinutes,
  getDownTripProximityRankMap,
  getProximityMarkingStyle,
  countTransportTrips,
} from '../utils/routeSort.ts';
import {
  ENGINE_COVER_SEAT_PAIRS,
  getEffectiveSeatCapacity,
  getRearRowConfig,
  getStandardRowLetters,
  hasEx1Seat,
  normalizeSeatCapacity,
  supportsEngineCover,
} from '../utils/seatPlan.ts';
import {
  formatCounterSerial,
  getCounterSerialNumber,
  getCountersForScheduleBooking,
  sortCountersBySerial,
} from '../utils/counterSort.ts';
import {
  downloadElementAsPDF,
  generateElementPngFile,
  printElementById,
  shareFilesWithFallback,
} from '../utils/pdfGenerator.ts';
import { resolveCompanyPrintLogoUrl } from '../utils/brandAssets.ts';
import {
  Armchair,
  Calendar,
  User,
  Phone,
  MapPin,
  CheckCircle,
  AlertTriangle,
  Printer,
  Download,
  RefreshCw,
  Check,
  FileSpreadsheet,
  Pencil,
  X,
  Navigation,
  Lock,
  Clock,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Timer,
  Share2,
} from 'lucide-react';

export const BookingPage: React.FC<{
  forcedDirection?: 'UP' | 'DOWN';
  onDirectionChange?: (dir: 'UP' | 'DOWN') => void;
  initialScheduleId?: string;
  bookingMode?: 'all' | 'road_only';
}> = ({ forcedDirection, onDirectionChange, initialScheduleId, bookingMode = 'all' }) => {
  const {
    user,
    isMasterAdmin,
    isModerator,
    isCoordinator,
    isChecker,
    isFuelManager,
    isAdvisor,
    isSupervisor,
    isDriver,
    canAccessRoadBooking,
  } = useAuth();
  const isRoadMode = bookingMode === 'road_only';
  const isBookingPointUser = user?.role === 'booking_point';
  const isReadOnlyViewer = isRoadMode
    ? !canAccessRoadBooking
    : isChecker || isFuelManager || isAdvisor || isSupervisor || isDriver;

  const [date, setDate] = useState<string>(getTodayDhakaDate());
  const [internalDirection, setInternalDirection] = useState<'UP' | 'DOWN'>(forcedDirection || 'UP');
  const direction: 'UP' | 'DOWN' = forcedDirection || internalDirection;
  const setDirection = (dir: 'UP' | 'DOWN') => {
    setInternalDirection(dir);
    onDirectionChange?.(dir);
  };
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [routes, setRoutes] = useState<RouteItem[]>([]);
  const [selectedScheduleId, setSelectedScheduleId] = useState<string>(initialScheduleId || '');
  const [currentSchedule, setCurrentSchedule] = useState<Schedule | null>(null);
  const [bookedSeats, setBookedSeats] = useState<Booking[]>([]);
  const [counters, setCounters] = useState<Counter[]>([]);
  const [selectedCounterId, setSelectedCounterId] = useState<string>(user?.counterId || '');

  // Booking Form State
  const [selectedSeats, setSelectedSeats] = useState<string[]>([]);
  const [manualFare, setManualFare] = useState<string>('');
  const [isManualFareOverridden, setIsManualFareOverridden] = useState<boolean>(false);
  const [cargoFare, setCargoFare] = useState<string>('');
  const [passengerName, setPassengerName] = useState<string>('');
  const [passengerPhone, setPassengerPhone] = useState<string>('');
  const [boardingPoint, setBoardingPoint] = useState<string>('');
  const [destination, setDestination] = useState<string>('');

  // UI state
  const [loading, setLoading] = useState<boolean>(false);
  const [bookingInProgress, setBookingInProgress] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);
  const [lastUpdatedBooking, setLastUpdatedBooking] = useState<Booking | null>(null);
  const [confirmCancelBookingId, setConfirmCancelBookingId] = useState<string | null>(null);
  const bookingFormRef = useRef<HTMLDivElement | null>(null);
  const editingBookingIdRef = useRef<string | null>(null);

  const { departureVersion } = useRealtime();
  const [departureLogs, setDepartureLogs] = useState<CounterDepartureLog[]>([]);
  const [counterTreeOpen, setCounterTreeOpen] = useState<boolean>(() => isRoadMode);
  const [counterSummaryOpen, setCounterSummaryOpen] = useState<boolean>(() => isSupervisor);
  const [nowModalCounter, setNowModalCounter] = useState<Counter | null>(null);
  const [expandedBookingRoutes, setExpandedBookingRoutes] = useState<Record<string, boolean>>({});

  useEffect(() => {
    editingBookingIdRef.current = editingBooking?.id || null;
  }, [editingBooking]);

  // Thermal Print Modal State
  const [printedBooking, setPrintedBooking] = useState<Booking | null>(null);

  // Checker Role: Manual Counter & Road Booking Passenger Count State
  const [checkerCounterInput, setCheckerCounterInput] = useState<string>('');
  const [checkerRoadInput, setCheckerRoadInput] = useState<string>('');
  const [checkerSaving, setCheckerSaving] = useState<boolean>(false);
  const [checkerSuccessMsg, setCheckerSuccessMsg] = useState<string>('');
  const [checkerErrorMsg, setCheckerErrorMsg] = useState<string>('');
  const [liveDhakaTime, setLiveDhakaTime] = useState<string>(() => getNowDhakaTime12h(false));
  const canEditCheckerCounts = isChecker || isMasterAdmin || isModerator;

  useEffect(() => {
    const timer = window.setInterval(() => {
      setLiveDhakaTime(getNowDhakaTime12h(false));
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  // Load active counters & routes
  const fetchCounters = async () => {
    try {
      const res = await api.getCounters();
      setCounters(res.counters);
    } catch (err) {
      console.error('Failed to load counters:', err);
    }
  };

  const fetchRoutes = async () => {
    try {
      const res = await api.getRoutes();
      setRoutes(res.routes || []);
    } catch (err) {
      console.error('Failed to load routes:', err);
    }
  };

  const roadCounterIds = useMemo(
    () =>
      new Set(
        counters
          .filter((c) => c.status === 'active' && c.counterType === 'road_booking')
          .map((c) => c.id)
      ),
    [counters]
  );

  const routeScopedCounterResult = useMemo(
    () =>
      getCountersForScheduleBooking({
        schedule: currentSchedule,
        direction,
        counters,
        routes,
        isRoadMode,
      }),
    [currentSchedule, direction, counters, routes, isRoadMode]
  );

  const directionCounters = useMemo(() => {
    const base = routeScopedCounterResult.counters;
    if (
      !isRoadMode &&
      editingBooking &&
      editingBooking.counterId &&
      !base.some((c) => c.id === editingBooking.counterId)
    ) {
      const editCnt = counters.find(
        (c) => c.id === editingBooking.counterId && c.tripDirection === direction
      );
      if (editCnt) {
        return sortCountersBySerial([...base, editCnt]);
      }
    }
    return base;
  }, [routeScopedCounterResult.counters, isRoadMode, editingBooking, counters, direction]);

  const formatBookingCounterOptionLabel = (c: Counter): string => {
    const sn = getCounterSerialNumber(c);
    const nameTrim = String(c.name || '').trim();
    const alreadyHasPrefix = /^[0-9০-৯]+[\s.)\-:]/.test(nameTrim);
    const serialPrefix = sn !== null && !alreadyHasPrefix ? `${sn}. ` : '';
    const roadTag = c.counterType === 'road_booking' ? ' · রোড' : '';
    return `${serialPrefix}${nameTrim} (${c.code})${roadTag}`;
  };

  useEffect(() => {
    if (!isRoadMode && user?.role === 'booking_point' && user?.counterId) {
      if (selectedCounterId !== user.counterId) {
        setSelectedCounterId(user.counterId);
      }
      return;
    }

    if (directionCounters.length > 0) {
      if (isRoadMode) {
        const routeSpecificRoad = directionCounters.find(
          (c) => c.counterType === 'road_booking'
        );
        const currentMatch = directionCounters.find((c) => c.id === selectedCounterId);
        const preferredRoad = currentMatch || routeSpecificRoad || directionCounters[0];
        if (selectedCounterId !== preferredRoad.id) {
          setSelectedCounterId(preferredRoad.id);
        }
      } else {
        const userCounterMatch =
          user?.counterId ? directionCounters.find((c) => c.id === user.counterId) : undefined;
        const currentMatch = directionCounters.find((c) => c.id === selectedCounterId);
        if (!currentMatch) {
          setSelectedCounterId(userCounterMatch?.id || directionCounters[0].id);
        }
      }
    } else {
      setSelectedCounterId('');
    }
  }, [
    direction,
    directionCounters,
    user?.counterId,
    user?.role,
    isRoadMode,
    selectedCounterId,
  ]);

  useEffect(() => {
    if (initialScheduleId) {
      setSelectedScheduleId(initialScheduleId);
    }
  }, [initialScheduleId]);

  // Reset stale trip selection immediately when switching between UP and DOWN booking
  useEffect(() => {
    setEditingBooking(null);
    setConfirmCancelBookingId(null);
    setSelectedSeats([]);
    setManualFare('');
    setIsManualFareOverridden(false);
    setCargoFare('');
    setErrorMsg('');
    setSuccessMsg('');
    setLastUpdatedBooking(null);
    setCurrentSchedule(null);
    setBookedSeats([]);
    if (!initialScheduleId) {
      setSelectedScheduleId('');
    }
  }, [direction]);

  // Load schedules strictly for selected calendar date and direction (excluding reconciled vehicles/trips)
  const fetchSchedules = async () => {
    setLoading(true);
    try {
      const [res, reconRes] = await Promise.all([
        api.getSchedules({ date, direction, exactDateOnly: true }),
        api.getReconciliations(date).catch(() => ({ reconciliations: [] })),
      ]);
      const reconciliations = reconRes?.reconciliations || [];
      const activeScheduleIds = new Set((res.schedules || []).map((s) => s.id));
      const reconciledTripIds = new Set<string>();
      const legacyReconciledVehicleIds = new Set<string>();
      const legacyReconciledVehicleRegs = new Set<string>();
      reconciliations.forEach((r) => {
        if (r.upTripId) reconciledTripIds.add(r.upTripId);
        if (r.downTripId) reconciledTripIds.add(r.downTripId);
        // Only apply vehicle-level lock if the reconciliation actually matches an active trip OR has no trip IDs at all
        const matchesActiveTrip =
          (r.upTripId && activeScheduleIds.has(r.upTripId)) ||
          (r.downTripId && activeScheduleIds.has(r.downTripId));
        const hasNoTripRef = !r.upTripId && !r.downTripId;
        if (matchesActiveTrip || hasNoTripRef) {
          if (r.vehicleId) legacyReconciledVehicleIds.add(r.vehicleId);
          if (r.vehicleRegNo && r.vehicleRegNo.trim() !== 'অনির্ধারিত') {
            legacyReconciledVehicleRegs.add(r.vehicleRegNo.trim().toUpperCase());
          }
        }
      });

      const exactMatches = (res.schedules || []).filter((s) => {
        if (s.date !== date || s.direction !== direction || s.status === 'cancelled') return false;
        if (s.reconciled) return false;
        if (reconciledTripIds.has(s.id)) return false;
        if (s.vehicleId && legacyReconciledVehicleIds.has(s.vehicleId)) return false;
        if (
          s.vehicleRegNo &&
          s.vehicleRegNo.trim() !== 'অনির্ধারিত' &&
          legacyReconciledVehicleRegs.has(s.vehicleRegNo.trim().toUpperCase())
        ) {
          return false;
        }
        return true;
      });

      const orderedSchedules =
        direction === 'DOWN'
          ? [...exactMatches].sort((a, b) => {
              if (a.date !== b.date) return a.date.localeCompare(b.date);
              return (
                parseDepartureTimeToMinutes(a.departureTime) -
                parseDepartureTimeToMinutes(b.departureTime)
              );
            })
          : groupSchedulesByRouteNumber(exactMatches).flatMap((g) => g.trips);

      setSchedules(orderedSchedules);
      if (orderedSchedules.length > 0) {
        const preferredId =
          initialScheduleId && orderedSchedules.some((s) => s.id === initialScheduleId)
            ? initialScheduleId
            : orderedSchedules.some((s) => s.id === selectedScheduleId)
            ? selectedScheduleId
            : orderedSchedules[0].id;
        setSelectedScheduleId(preferredId);
      } else {
        setSelectedScheduleId('');
        setCurrentSchedule(null);
        setBookedSeats([]);
      }
    } catch (err) {
      console.error('Failed to load schedules:', err);
    } finally {
      setLoading(false);
    }
  };

  // Load details for selected schedule
  const fetchScheduleDetails = async (id: string) => {
    if (!id) return;
    try {
      const res = await api.getScheduleDetails(id);
      setCurrentSchedule(res.schedule);
      setBookedSeats(res.bookings);
      // Clean selected seats that might have been booked by someone else (excluding booking currently being edited)
      const activeEditId = editingBookingIdRef.current;
      const bookedSet = new Set(
        res.bookings
          .filter((b) => b.id !== activeEditId)
          .flatMap((b) => b.seatNumbers)
      );
      setSelectedSeats((prev) => prev.filter((s) => !bookedSet.has(s)));
    } catch (err) {
      console.error('Failed to load schedule details:', err);
    }
  };

  useEffect(() => {
    fetchCounters();
    fetchRoutes();
  }, []);

  useEffect(() => {
    fetchSchedules();
  }, [date, direction]);

  useEffect(() => {
    if (selectedScheduleId) {
      fetchScheduleDetails(selectedScheduleId);
      setEditingBooking(null);
      setConfirmCancelBookingId(null);
      setSelectedSeats([]);
      setManualFare('');
      setIsManualFareOverridden(false);
      setCargoFare('');
      setErrorMsg('');
      setSuccessMsg('');
      setLastUpdatedBooking(null);
      setCheckerSuccessMsg('');
      setCheckerErrorMsg('');
    }
  }, [selectedScheduleId]);

  useEffect(() => {
    if (currentSchedule) {
      setCheckerCounterInput(
        currentSchedule.checkerCounterSeats !== undefined
          ? String(currentSchedule.checkerCounterSeats)
          : ''
      );
      setCheckerRoadInput(
        currentSchedule.checkerRoadSeats !== undefined
          ? String(currentSchedule.checkerRoadSeats)
          : ''
      );
    } else {
      setCheckerCounterInput('');
      setCheckerRoadInput('');
    }
  }, [
    currentSchedule?.id,
    currentSchedule?.checkerCounterSeats,
    currentSchedule?.checkerRoadSeats,
  ]);

  useEffect(() => {
    if (!currentSchedule?.id) {
      setDepartureLogs([]);
      return;
    }
    let cancelled = false;
    api
      .getCounterDepartures({
        date: currentSchedule.date,
        scheduleId: currentSchedule.id,
      })
      .then((res) => {
        if (!cancelled) {
          setDepartureLogs(res?.logs || []);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [currentSchedule?.id, currentSchedule?.date, departureVersion]);

  // Real-time synchronization across pages and tabs
  useDataSync(
    useCallback(() => {
      fetchCounters();
      fetchRoutes();
      fetchSchedules();
      if (selectedScheduleId) {
        fetchScheduleDetails(selectedScheduleId);
      }
    }, [selectedScheduleId, date, direction])
  );

  // Seat click toggle
  const handleSeatToggle = (seatId: string) => {
    setErrorMsg('');
    setSelectedSeats((prev) => {
      const next = prev.includes(seatId) ? prev.filter((s) => s !== seatId) : [...prev, seatId];
      // If user hasn't typed anything yet or wants a sensible starting suggestion
      return next;
    });
  };

  // Current counter color, per-seat rate & commission calculation
  // Strictly sourced from counter's fixed passengerFare (never route/schedule fare)
  const activeCounter = counters.find((c) => c.id === selectedCounterId);
  const currentCounterColor = activeCounter?.seatColor || user?.counterColor || '#2563EB';
  const perSeatRate =
    activeCounter?.passengerFare && Number(activeCounter.passengerFare) > 0
      ? Number(activeCounter.passengerFare)
      : 0;
  const multipliedRefFare =
    selectedSeats.length > 0 && perSeatRate > 0 ? perSeatRate * selectedSeats.length : 0;

  useEffect(() => {
    if (selectedSeats.length === 0) {
      setManualFare('');
      setIsManualFareOverridden(false);
    } else if (!isManualFareOverridden) {
      // Auto-populate only when counter has a fixed passengerFare; otherwise stay blank
      setManualFare(multipliedRefFare > 0 ? String(multipliedRefFare) : '');
    }
  }, [selectedSeats.length, perSeatRate, multipliedRefFare, selectedCounterId, currentSchedule?.id, isManualFareOverridden]);

  const parsedSeatFare =
    selectedSeats.length > 0
      ? manualFare.trim() !== '' && !isNaN(Number(manualFare))
        ? Math.max(0, Number(manualFare))
        : multipliedRefFare
      : 0;
  const parsedCargoFare =
    cargoFare.trim() !== '' && !isNaN(Number(cargoFare)) ? Math.max(0, Number(cargoFare)) : 0;
  const commissionPercent = Math.min(100, Math.max(0, Number(activeCounter?.commissionPercent) || 0));
  const grossSeatFare = selectedSeats.length > 0 ? parsedSeatFare : 0;
  const commissionAmount =
    selectedSeats.length > 0 && commissionPercent > 0
      ? Math.round((grossSeatFare * commissionPercent) / 100)
      : 0;
  const netSeatFare = Math.max(0, grossSeatFare - commissionAmount);
  const passengerTotalFare = grossSeatFare + parsedCargoFare;
  const currentTotalFare = netSeatFare + parsedCargoFare;

  const handleStartEditBooking = (b: Booking) => {
    if (isRoadMode && !roadCounterIds.has(b.counterId)) {
      return;
    }
    const fp = getBookingTicketPrintParts(b);
    const bookingCounter = counters.find((c) => c.id === b.counterId);
    const cntRate =
      bookingCounter?.passengerFare && Number(bookingCounter.passengerFare) > 0
        ? Number(bookingCounter.passengerFare)
        : 0;
    const expectedFixed = cntRate > 0 && b.seatNumbers.length > 0 ? cntRate * b.seatNumbers.length : 0;
    const wasOverridden =
      b.seatNumbers.length > 0 && (expectedFixed <= 0 || fp.grossSeatFare !== expectedFixed);

    setEditingBooking(b);
    setConfirmCancelBookingId(null);
    setErrorMsg('');
    setSuccessMsg('');
    setLastUpdatedBooking(null);
    if (!isRoadMode) {
      setSelectedCounterId(b.counterId);
    }
    setSelectedSeats([...(b.seatNumbers || [])]);
    setIsManualFareOverridden(wasOverridden);
    setManualFare(b.seatNumbers.length > 0 ? String(fp.grossSeatFare) : '');
    setCargoFare(fp.cargoFare > 0 ? String(fp.cargoFare) : '');
    setPassengerName(b.passengerName || '');
    setPassengerPhone(b.passengerPhone || '');
    setBoardingPoint(b.boardingPoint || '');
    setDestination(b.destination || '');

    window.setTimeout(() => {
      bookingFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 50);
  };

  const handleCancelEditBooking = () => {
    setEditingBooking(null);
    setSelectedSeats([]);
    setManualFare('');
    setIsManualFareOverridden(false);
    setCargoFare('');
    setPassengerName('');
    setPassengerPhone('');
    setBoardingPoint('');
    setDestination('');
    setErrorMsg('');
  };

  // Handle Submit Booking (New Booking OR Edit Existing Booking)
  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlyViewer) {
      setErrorMsg('আপনার রোলে এই সেকশনে সিট বুকিং অনুমোদিত নয়।');
      return;
    }
    if (!currentSchedule) {
      setErrorMsg('অনুগ্রহ করে একটি ট্রিপ শিডিউল নির্বাচন করুন।');
      return;
    }

    if (selectedSeats.length === 0 && parsedCargoFare <= 0) {
      setErrorMsg('কমপক্ষে একটি আসন নির্বাচন করুন অথবা মালের ভাড়া প্রদান করুন!');
      return;
    }

    if (!selectedCounterId) {
      setErrorMsg(
        isRoadMode
          ? `এই দিকের (${direction === 'UP' ? 'আপ' : 'ডাউন'}) জন্য কোনো সক্রিয় রোড বুকিং কাউন্টার পাওয়া যায়নি!`
          : 'অনুগ্রহ করে বুকিংয়ের জন্য একটি সক্রিয় কাউন্টার নির্বাচন করুন!'
      );
      return;
    }

    const hasExplicitFare = manualFare.trim() !== '' && !isNaN(Number(manualFare)) && Number(manualFare) >= 0;
    if (selectedSeats.length > 0 && !hasExplicitFare && multipliedRefFare <= 0) {
      setErrorMsg('অনুগ্রহ করে নির্বাচিত সিট বুকিংয়ের জন্য সিট ভাড়ার পরিমাণ যুক্ত করুন!');
      return;
    }

    setBookingInProgress(true);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      if (editingBooking) {
        const res = await api.updateBooking(editingBooking.id, {
          counterId: selectedCounterId,
          passengerName,
          passengerPhone,
          boardingPoint: boardingPoint || activeCounter?.name || '',
          destination: destination || (currentSchedule.direction === 'UP' ? 'ঢাকা' : 'মাদারীপুর'),
          seatNumbers: selectedSeats,
          grossSeatFare: selectedSeats.length > 0 ? grossSeatFare : 0,
          seatFare: selectedSeats.length > 0 ? netSeatFare : 0,
          cargoFare: parsedCargoFare,
          totalFare: currentTotalFare,
          farePerSeat: selectedSeats.length > 0 && perSeatRate > 0 ? perSeatRate : undefined,
        });

        setSuccessMsg(
          `টিকিট নং ${res.booking.ticketNo} সফলভাবে আপডেট হয়েছে! (${
            selectedSeats.length > 0
              ? `সিট: ${selectedSeats.join(', ')} · নিট জমা ${formatTaka(currentTotalFare)}`
              : `মালের ভাড়া ${formatTaka(parsedCargoFare)}`
          })`
        );
        setLastUpdatedBooking(res.booking);
        setEditingBooking(null);
        setSelectedSeats([]);
        setManualFare('');
        setIsManualFareOverridden(false);
        setCargoFare('');
        setPassengerName('');
        setPassengerPhone('');
        setBoardingPoint('');
        setDestination('');

        await fetchScheduleDetails(currentSchedule.id);
      } else {
        const res = await api.createBooking({
          scheduleId: currentSchedule.id,
          counterId: selectedCounterId,
          passengerName,
          passengerPhone,
          boardingPoint: boardingPoint || activeCounter?.name || '',
          destination: destination || (currentSchedule.direction === 'UP' ? 'ঢাকা' : 'মাদারীপুর'),
          seatNumbers: selectedSeats,
          grossSeatFare: selectedSeats.length > 0 ? grossSeatFare : 0,
          seatFare: selectedSeats.length > 0 ? netSeatFare : 0,
          cargoFare: parsedCargoFare,
          totalFare: currentTotalFare,
          farePerSeat: selectedSeats.length > 0 && perSeatRate > 0 ? perSeatRate : undefined,
        });

        setSuccessMsg(
          selectedSeats.length > 0
            ? `সিট (${selectedSeats.join(', ')}) — যাত্রী পরিশোধ ${formatTaka(passengerTotalFare)}${
                commissionAmount > 0
                  ? ` (কমিশন ${toBengaliDigits(commissionPercent)}%: -${formatTaka(commissionAmount)}, নিট জমা ${formatTaka(currentTotalFare)})`
                  : ''
              } সফলভাবে বুকিং সম্পন্ন হয়েছে!`
            : `মালামাল বুকিং — মালের ভাড়া ${formatTaka(parsedCargoFare)} সফলভাবে সংরক্ষণ করা হয়েছে!`
        );
        setLastUpdatedBooking(res.booking);
        // Open thermal ticket modal immediately
        setPrintedBooking(res.booking);

        // Clear form
        setSelectedSeats([]);
        setManualFare('');
        setIsManualFareOverridden(false);
        setCargoFare('');
        setPassengerName('');
        setPassengerPhone('');

        // Refresh schedule
        await fetchScheduleDetails(currentSchedule.id);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'বুকিং সম্পন্ন করা সম্ভব হয়নি। সিটটি হয়তো অন্য কেউ নিয়ে নিয়েছে!');
      if (currentSchedule) {
        await fetchScheduleDetails(currentSchedule.id);
      }
    } finally {
      setBookingInProgress(false);
    }
  };

  const handleSaveCheckerCounts = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentSchedule) return;

    const toAscii = (v: string) =>
      v.replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d))).trim();

    const counterNum = checkerCounterInput.trim() === '' ? 0 : Number(toAscii(checkerCounterInput));
    const roadNum = checkerRoadInput.trim() === '' ? 0 : Number(toAscii(checkerRoadInput));

    if (!Number.isFinite(counterNum) || counterNum < 0 || counterNum > 200) {
      setCheckerErrorMsg('কাউন্টার বুকিংয়ের সঠিক সংখ্যা লিখুন (০-২০০)।');
      return;
    }
    if (!Number.isFinite(roadNum) || roadNum < 0 || roadNum > 200) {
      setCheckerErrorMsg('রোড বুকিংয়ের সঠিক সংখ্যা লিখুন (০-২০০)।');
      return;
    }

    setCheckerSaving(true);
    setCheckerErrorMsg('');
    setCheckerSuccessMsg('');
    try {
      const res = await api.updateScheduleCheckerCounts(currentSchedule.id, {
        checkerCounterSeats: Math.round(counterNum),
        checkerRoadSeats: Math.round(roadNum),
      });
      setCurrentSchedule(res.schedule);
      setSchedules((prev) =>
        prev.map((s) => (s.id === res.schedule.id ? { ...s, ...res.schedule } : s))
      );
      setCheckerSuccessMsg(
        `সংরক্ষিত: কাউন্টার ${toBengaliDigits(Math.round(counterNum))} জন + রোড ${toBengaliDigits(
          Math.round(roadNum)
        )} জন = মোট ${toBengaliDigits(Math.round(counterNum) + Math.round(roadNum))} জন (${
          currentSchedule.direction === 'UP' ? 'আপ' : 'ডাউন'
        } ট্রিপ ডাটাবেইজে জমা হয়েছে)।`
      );
    } catch (err: any) {
      setCheckerErrorMsg(err.message || 'চেকার সংখ্যা সংরক্ষণ করা যায়নি।');
    } finally {
      setCheckerSaving(false);
    }
  };

  const todayDhaka = getTodayDhakaDate();
  const routeGroups = groupSchedulesByRouteNumber(schedules);
  const downProximityMap =
    direction === 'DOWN' ? getDownTripProximityRankMap(schedules) : new Map<string, 1 | 2 | 3>();

  return (
    <div className="space-y-2">
      {/* Top Controls: Date, Direction & Route Drawer Selector */}
      <div className="vms-bevel-card rounded-xl overflow-hidden">
        <div className="vms-bevel-header px-2.5 py-1.5 flex flex-col md:flex-row md:items-center justify-between gap-1.5">
          <div className="flex items-center gap-2 min-w-0">
            {isRoadMode ? (
              <Navigation className="w-4 h-4 shrink-0 text-emerald-700 dark:text-[#22ff66]" />
            ) : (
              <Armchair className="w-4 h-4 shrink-0 text-[#0284c7] dark:text-[#38bdf8]" />
            )}
            <div className="min-w-0">
              <h2 className="text-xs sm:text-sm font-bold leading-tight truncate text-slate-900 dark:text-white">
                {isRoadMode
                  ? direction === 'UP'
                    ? 'রোড বুকিং — আপ ট্রিপ'
                    : 'রোড বুকিং — ডাউন ট্রিপ'
                  : direction === 'UP'
                  ? 'আপ ট্রিপ সিট বুকিং (মাদারীপুর ➜ ঢাকা)'
                  : 'ডাউন ট্রিপ সিট বুকিং (ঢাকা ➜ মাদারীপুর)'}
              </h2>
              <p className="hidden lg:block text-[10px] text-slate-600 dark:text-[#93c5fd] leading-tight truncate">
                {isRoadMode
                  ? 'পথিমধ্যে যাত্রী ও মালের ভাড়া সরাসরি ওয়েবিলের "রোড" খাতে যোগ হবে'
                  : 'রুট ড্রয়ার খুলে ট্রিপ নির্বাচন করে দ্রুত আসন বুকিং ও প্রিন্ট করুন'}
              </p>
            </div>
          </div>

          {/* Single-Line Scrollable Controls */}
          <div className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-0.5 md:pb-0 shrink-0">
            {!forcedDirection && (
              <div className="flex flex-nowrap vms-tab-group p-0.5 rounded-lg text-[11px] font-bold gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setDirection('UP')}
                  className={`px-2 py-1 rounded-md transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    direction === 'UP' ? 'vms-tab-selected' : 'vms-tab-idle'
                  }`}
                >
                  আপ ট্রিপ
                </button>
                <button
                  type="button"
                  onClick={() => setDirection('DOWN')}
                  className={`px-2 py-1 rounded-md transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    direction === 'DOWN' ? 'vms-tab-selected' : 'vms-tab-idle'
                  }`}
                >
                  ডাউন ট্রিপ
                </button>
              </div>
            )}
            {forcedDirection && (
              <span className="px-2 py-1 rounded-lg vms-bevel-btn text-[11px] font-extrabold text-[#1e3a8a] dark:text-[#38bdf8] whitespace-nowrap shrink-0">
                {direction === 'UP' ? 'আপ ট্রিপ' : 'ডাউন ট্রিপ'}
              </span>
            )}

            <div className="flex items-center gap-1 vms-bevel-btn px-2 py-1 rounded-lg text-[11px] font-bold text-slate-900 dark:text-white shrink-0">
              <Calendar className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#38bdf8]" />
              <DateInput
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="bg-transparent outline-none cursor-pointer text-[11px]"
              />
            </div>

            {date !== todayDhaka && (
              <button
                type="button"
                onClick={() => setDate(todayDhaka)}
                className="px-2 py-1 vms-bevel-btn text-[#1e3a8a] dark:text-[#38bdf8] rounded-lg text-[11px] font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                আজ
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                fetchSchedules();
                if (selectedScheduleId) fetchScheduleDetails(selectedScheduleId);
              }}
              className="p-1.5 vms-bevel-btn text-[#1d4ed8] dark:text-[#38bdf8] rounded-lg transition-all shrink-0 cursor-pointer"
              title="রিফ্রেশ"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Route-Based Collapsible Drawer List (Both UP and DOWN) */}
        <div className="p-2 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#1d4ed8] shrink-0" />
              <span className="truncate">
                রুট ড্রয়ার তালিকা ({formatBengaliDate(date)} ·{' '}
                {toBengaliDigits(countTransportTrips(schedules).trips)} ট্রিপ)
              </span>
            </div>
            {routeGroups.length > 0 && (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const next: Record<string, boolean> = {};
                    routeGroups.forEach((g) => {
                      next[`${direction}__${g.routeNumber}__${g.routeName}`] = true;
                    });
                    setExpandedBookingRoutes(next);
                  }}
                  className="px-2 py-0.5 vms-bevel-btn vms-glow-blue rounded text-[10.5px] font-bold whitespace-nowrap cursor-pointer"
                >
                  <span className="vms-neon-label">সব খুলুন</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next: Record<string, boolean> = {};
                    routeGroups.forEach((g) => {
                      next[`${direction}__${g.routeNumber}__${g.routeName}`] = false;
                    });
                    setExpandedBookingRoutes(next);
                  }}
                  className="px-2 py-0.5 vms-bevel-btn rounded text-[10.5px] font-bold whitespace-nowrap cursor-pointer"
                >
                  <span className="vms-neon-label">সব বন্ধ করুন</span>
                </button>
              </div>
            )}
          </div>

          {schedules.length === 0 ? (
            <div className="p-3 bg-[#f8fafc] rounded-xl text-center text-xs text-slate-600 border border-slate-200">
              নির্বাচিত তারিখ ({formatBengaliDate(date)}) এ কোনো বুকিংযোগ্য{' '}
              {direction === 'UP' ? 'আপ ট্রিপ' : 'ডাউন ট্রিপ'} পাওয়া যায়নি।
            </div>
          ) : (
            <div className="space-y-1.5">
              {routeGroups.map((group, gIdx) => {
                const groupTripStats = countTransportTrips(group.trips);
                const routeDrawerKey = `${direction}__${group.routeNumber}__${group.routeName}`;
                const containsSelected = group.trips.some((s) => s.id === selectedScheduleId);
                const isRouteOpen =
                  expandedBookingRoutes[routeDrawerKey] ??
                  (containsSelected || (!selectedScheduleId && gIdx === 0));

                return (
                  <div
                    key={routeDrawerKey}
                    className="vms-seatplan-route-card rounded-xl overflow-hidden"
                  >
                    {/* Collapsible 1-Line Route Drawer Header */}
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedBookingRoutes((prev) => ({
                          ...prev,
                          [routeDrawerKey]: !(
                            prev[routeDrawerKey] ??
                            (containsSelected || (!selectedScheduleId && gIdx === 0))
                          ),
                        }))
                      }
                      aria-expanded={isRouteOpen}
                      className={`no-bevel w-full vms-seatplan-route-header text-xs cursor-pointer ${
                        !isRouteOpen ? '!border-b-0' : ''
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-bold min-w-0 flex-1">
                        <span className="w-5 h-5 rounded vms-seatplan-block flex items-center justify-center shrink-0 text-slate-800 dark:text-white">
                          {isRouteOpen ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" />
                          )}
                        </span>
                        <span className="px-2 py-0.5 rounded-md text-[10.5px] font-black tabular-nums vms-seatplan-block text-slate-900 dark:text-white border border-[#b6c5d8] dark:border-[#496dad] shrink-0 whitespace-nowrap">
                          {toBengaliDigits(group.routeNumber)} নং রুট
                        </span>
                        <span className="font-extrabold truncate text-left text-slate-900 dark:text-white">
                          {stripRouteNumberPrefix(group.routeName)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded-md vms-info-chip text-[10px] font-extrabold tabular-nums">
                          {toBengaliDigits(groupTripStats.trips)} ট্রিপ ({toBengaliDigits(groupTripStats.singles)})
                        </span>
                        <span className="px-2 py-0.5 rounded vms-bevel-btn vms-glow-blue text-[10px] font-extrabold">
                          <span className="vms-neon-label">{isRouteOpen ? 'বন্ধ' : 'খুলুন'}</span>
                        </span>
                      </div>
                    </button>

                    {/* Route Trips Table */}
                    {isRouteOpen && (
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-left text-[11px]">
                        <thead>
                          <tr className="font-bold text-[11px]">
                            <th className="py-1.5 px-2 text-center w-10">ক্রম</th>
                            <th className="py-1.5 px-2 whitespace-nowrap">তারিখ</th>
                            <th className="py-1.5 px-2 whitespace-nowrap">ট্রিপ নং</th>
                            <th className="py-1.5 px-2 whitespace-nowrap">ছাড়ার সময়</th>
                            <th className="py-1.5 px-2 whitespace-nowrap">গাড়ি নম্বর</th>
                            <th className="py-1.5 px-2 whitespace-nowrap">সুপারভাইজার</th>
                            <th className="py-1.5 px-2 text-center whitespace-nowrap">খালি আসন</th>
                            <th className="py-1.5 px-2 text-center whitespace-nowrap">সিলেক্ট</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#b6c5d8] dark:divide-[#4163a1]">
                          {group.trips.map((sch, idx) => {
                            const isSelected = sch.id === selectedScheduleId;
                            const bookedCount = sch.totalBookedSeats || 0;
                            const effectiveCapacity = getEffectiveSeatCapacity(
                              sch.seatCapacity,
                              sch.hasEngineCoverSeats
                            );
                            const availableCount = effectiveCapacity - bookedCount;
                            const proximityRank =
                              direction === 'DOWN' ? downProximityMap.get(sch.id) : undefined;
                            const proximityStyle = proximityRank
                              ? getProximityMarkingStyle(proximityRank as 1 | 2 | 3)
                              : null;

                            return (
                              <tr
                                key={sch.id}
                                onClick={() => setSelectedScheduleId(sch.id)}
                                className={`cursor-pointer transition-colors ${
                                  isSelected
                                    ? 'font-semibold ring-2 ring-inset ring-[#00d95f] dark:ring-[#00e5ff]'
                                    : ''
                                }`}
                              >
                                <td className="py-1.5 px-2 text-center font-bold tabular-nums">
                                  {toBengaliDigits(direction === 'DOWN' ? idx + 1 : sch.serialInRoute)}
                                </td>
                                <td className="py-1.5 px-2 whitespace-nowrap tabular-nums">
                                  {formatBengaliDate(sch.date)}
                                </td>
                                <td className="py-1.5 px-2 font-mono font-bold whitespace-nowrap">
                                  <span>{sch.tripNo}</span>
                                  {sch.tripSequenceLabel && (
                                    <span className="ml-1 text-[10px] font-sans font-bold">
                                      ({sch.tripSequenceLabel})
                                    </span>
                                  )}
                                  {sch.isNightHold && (
                                    <span className="ml-1 text-[10px] font-sans font-bold">
                                      · নাইট হোল্ড
                                    </span>
                                  )}
                                </td>
                                <td className="py-1.5 px-2 font-mono font-bold whitespace-nowrap tabular-nums">
                                  <span>{formatTime12Hour(sch.departureTime)}</span>
                                  {proximityRank && proximityStyle && (
                                    <span
                                      className="ml-1.5 inline-block px-1.5 py-0.5 rounded border text-[9.5px] font-sans font-extrabold"
                                      style={{
                                        background: proximityStyle.badgeBackground,
                                        color: proximityStyle.badgeTextColor,
                                        borderColor: proximityStyle.borderColor,
                                      }}
                                    >
                                      আসন্ন #{toBengaliDigits(proximityRank)}
                                    </span>
                                  )}
                                </td>
                                <td className="py-1.5 px-2 font-bold whitespace-nowrap tabular-nums">
                                  {sch.vehicleRegNo}
                                </td>
                                <td className="py-1.5 px-2 whitespace-nowrap">
                                  {sch.supervisor || 'অনির্ধারিত'}
                                </td>
                                <td className="py-1.5 px-2 text-center whitespace-nowrap tabular-nums">
                                  <span className="font-bold">
                                    {toBengaliDigits(availableCount)}
                                  </span>
                                  <span className="opacity-70">
                                    /{toBengaliDigits(effectiveCapacity)}
                                  </span>
                                </td>
                                <td className="py-1.5 px-2 text-center whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedScheduleId(sch.id);
                                    }}
                                    className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                      isSelected
                                        ? 'vms-tab-selected vms-glow-emerald'
                                        : 'vms-bevel-btn vms-glow-blue'
                                    }`}
                                  >
                                    <span className="vms-neon-label">{isSelected ? 'নির্বাচিত' : 'সিলেক্ট'}</span>
                                  </button>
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
            </div>
          )}
        </div>
      </div>

      {/* Main Layout: Left Bus Seat Map, Right Booking Form */}
      {currentSchedule && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
            {/* Left Column: Interactive Seat Plan */}
            <div className="md:col-span-6 xl:col-span-5 bg-white dark:bg-[#0d182b] p-3 sm:p-4 rounded-2xl border border-slate-200 dark:border-[#1e3358] shadow-2xs flex flex-col items-center">
              {/* Alert Banner if Trip Info Changed */}
              <div className="w-full">
                <TripAlertBanner schedule={currentSchedule} />
              </div>

              {/* Seat Plan Crew Strip + Print / PDF Export Bar */}
              <div className="w-full mb-2.5 px-2.5 py-2 bg-[#f8fafc] dark:bg-[#0b1424] rounded-xl border border-slate-200 dark:border-[#1e3358] flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 text-[10.5px] leading-snug text-slate-700 dark:text-slate-200">
                  <div className="font-extrabold text-slate-900 dark:text-white truncate">
                    গাড়ি: <span className="font-mono">{currentSchedule.vehicleRegNo || 'অনির্ধারিত'}</span> ·{' '}
                    ট্রিপ: <span className="font-mono">{currentSchedule.tripNo}</span>
                  </div>
                  <div className="text-slate-600 dark:text-slate-300 truncate">
                    সুপারভাইজার: <strong>{currentSchedule.supervisor || 'অনির্ধারিত'}</strong> · ড্রাইভার:{' '}
                    <strong>{currentSchedule.driver || 'অনির্ধারিত'}</strong>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      printElementById(
                        'printable-booking-seat-plan',
                        `SeatPlan-${currentSchedule.tripNo}-${currentSchedule.date}`,
                        'A4'
                      )
                    }
                    className="px-2.5 py-1 vms-bevel-btn vms-glow-blue rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    title="গাড়ি, সুপারভাইজার, ড্রাইভার, সিট প্ল্যান ও কাউন্টার বুকিংসহ প্রিন্ট করুন"
                  >
                    <Printer className="w-3.5 h-3.5 text-[#1d63ff] dark:text-[#2b95ff]" />
                    <span className="vms-neon-label">সিট প্ল্যান প্রিন্ট</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await downloadElementAsPDF(
                          'printable-booking-seat-plan',
                          `SeatPlan-${currentSchedule.tripNo}-${currentSchedule.date}.pdf`,
                          'portrait',
                          'a4'
                        );
                      } catch {
                        printElementById(
                          'printable-booking-seat-plan',
                          `SeatPlan-${currentSchedule.tripNo}-${currentSchedule.date}`,
                          'A4'
                        );
                      }
                    }}
                    className="px-2.5 py-1 vms-bevel-btn vms-glow-rose rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    title="সিট প্ল্যান ও কাউন্টার বুকিং রিপোর্ট PDF ডাউনলোড করুন"
                  >
                    <Download className="w-3.5 h-3.5 text-[#e11d48] dark:text-[#ff4769]" />
                    <span className="vms-neon-label">PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const file = await generateElementPngFile(
                          'printable-booking-seat-plan',
                          `SeatPlan-${currentSchedule.tripNo}-${currentSchedule.date}.png`,
                          'a4',
                          'portrait'
                        );
                        await shareFilesWithFallback(file, {
                          title: `সিট প্ল্যান — ${currentSchedule.vehicleRegNo || currentSchedule.tripNo}`,
                        });
                      } catch {
                        // silent fallback
                      }
                    }}
                    className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    title="সিট প্ল্যান ইমেজ WhatsApp-এ শেয়ার করুন"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>শেয়ার</span>
                  </button>
                </div>
              </div>

              {/* Compact Checking Info + Checker Entry directly above SeatMap */}
              {(() => {
                const effectiveTotalSeats = getEffectiveSeatCapacity(
                  currentSchedule.seatCapacity,
                  currentSchedule.hasEngineCoverSeats
                );
                const counterVal = canEditCheckerCounts
                  ? Math.max(0, Number(checkerCounterInput || 0) || 0)
                  : Math.max(0, Number(currentSchedule.checkerCounterSeats || 0) || 0);
                const roadVal = canEditCheckerCounts
                  ? Math.max(0, Number(checkerRoadInput || 0) || 0)
                  : Math.max(0, Number(currentSchedule.checkerRoadSeats || 0) || 0);
                const totalChecked = counterVal + roadVal;
                const remainingSeats = effectiveTotalSeats - totalChecked;
                const checkingTimeText = currentSchedule.checkerUpdatedAt
                  ? formatTime12Hour(currentSchedule.checkerUpdatedAt)
                  : 'জমা হয়নি';

                return (
                  <form
                    onSubmit={canEditCheckerCounts ? handleSaveCheckerCounts : (e) => e.preventDefault()}
                    className="w-full mb-3 px-3 py-2.5 bg-[#f8fafc] dark:bg-[#0b1424] rounded-xl border border-[#bfdbfe] dark:border-[#1e3358] space-y-1.5"
                  >
                    {/* Line 1: চেকিং ইনফো* আপ/ডাউন রুট (চেকিং টাইম) এখন */}
                    <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-extrabold text-[#1e3a8a] dark:text-[#5ceeff] border-b border-[#dbeafe] dark:border-[#1e3358] pb-1">
                      <div className="flex flex-wrap items-center gap-1 min-w-0">
                        <span className="text-[#dc2626] dark:text-[#ff4769]">চেকিং ইনফো*</span>
                        <span>{currentSchedule.direction === 'UP' ? 'আপ' : 'ডাউন'}</span>
                        <span className="truncate">
                          {formatCompactRouteDisplay(currentSchedule.routeNumber, currentSchedule.routeName)}
                        </span>
                        <span className="text-[#1d4ed8] dark:text-[#38bdf8] font-mono tabular-nums">({checkingTimeText})</span>
                      </div>
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 vms-info-chip text-[10px] font-black shrink-0">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#16a34a] dark:bg-[#00ff7f]" />
                        <span>এখন {liveDhakaTime}</span>
                      </span>
                    </div>

                    {/* Line 2: তারিখ - গাড়ি নং - ছাড়ার সময় - সুভা নাম */}
                    <div className="text-[11px] font-bold text-slate-800 dark:text-slate-200 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 tabular-nums">
                      <span>{formatBengaliDate(currentSchedule.date)}</span>
                      <span className="text-slate-400">-</span>
                      <span className="font-mono font-black text-slate-950 dark:text-white">{currentSchedule.vehicleRegNo}</span>
                      <span className="text-slate-400">-</span>
                      <span className="font-mono text-[#1e3a8a] dark:text-[#5ceeff]">{formatTime12Hour(currentSchedule.departureTime)}</span>
                      <span className="text-slate-400">-</span>
                      <span>সুভা {currentSchedule.supervisor || 'অনির্ধারিত'}</span>
                    </div>

                    {/* Line 3: সিট সংখ্যা - কাউবুক + রোডবুক = মোট বুক (+ সাবমিট) */}
                    <div className="pt-0.5 flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-extrabold text-[#1e3a8a] dark:text-slate-200 tabular-nums">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="px-1.5 py-0.5 vms-info-chip font-bold">
                          সিট {toBengaliDigits(effectiveTotalSeats)}
                        </span>
                        <span className="text-slate-400">-</span>
                        <label className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-200">
                          <span>কাউবুক</span>
                          {canEditCheckerCounts ? (
                            <input
                              type="number"
                              min="0"
                              max="200"
                              value={checkerCounterInput}
                              onChange={(e) => setCheckerCounterInput(e.target.value)}
                              placeholder="০"
                              className="w-12 px-1.5 py-0.5 bg-white dark:bg-[#09101e] border border-slate-300 dark:border-[#2a4575] rounded text-center text-xs font-black text-slate-950 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8] tabular-nums"
                            />
                          ) : (
                            <span className="px-1.5 py-0.5 vms-info-chip font-black">
                              {toBengaliDigits(counterVal)}
                            </span>
                          )}
                        </label>
                        <span>+</span>
                        <label className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-200">
                          <span>রোডবুক</span>
                          {canEditCheckerCounts ? (
                            <input
                              type="number"
                              min="0"
                              max="200"
                              value={checkerRoadInput}
                              onChange={(e) => setCheckerRoadInput(e.target.value)}
                              placeholder="০"
                              className="w-12 px-1.5 py-0.5 bg-white dark:bg-[#09101e] border border-slate-300 dark:border-[#2a4575] rounded text-center text-xs font-black text-slate-950 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8] tabular-nums"
                            />
                          ) : (
                            <span className="px-1.5 py-0.5 vms-info-chip font-black">
                              {toBengaliDigits(roadVal)}
                            </span>
                          )}
                        </label>
                        <span>=</span>
                        <span
                          className={`px-1.5 py-0.5 vms-info-chip font-black ${
                            remainingSeats < 0
                              ? 'vms-glow-rose'
                              : 'vms-glow-blue'
                          }`}
                        >
                          মোট বুক {toBengaliDigits(totalChecked)}
                        </span>
                      </div>

                      {canEditCheckerCounts && (
                        <button
                          type="submit"
                          disabled={checkerSaving}
                          className="px-2.5 py-1 vms-bevel-btn vms-glow-blue rounded-md text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                        >
                          <span className="vms-neon-label">{checkerSaving ? 'জমা...' : 'সাবমিট'}</span>
                        </button>
                      )}
                    </div>

                    {checkerErrorMsg && (
                      <div className="text-[10.5px] font-bold text-red-700 dark:text-rose-300 bg-red-50 dark:bg-rose-950/40 border border-red-200 dark:border-rose-700 rounded px-2 py-1">
                        {checkerErrorMsg}
                      </div>
                    )}
                    {checkerSuccessMsg && (
                      <div className="text-[10.5px] font-bold text-[#1e3a8a] dark:text-[#5ceeff] bg-[#eff6ff] dark:bg-[#102447] border border-[#bfdbfe] dark:border-[#2c528f] rounded px-2 py-1">
                        {checkerSuccessMsg}
                      </div>
                    )}
                  </form>
                );
              })()}

              <SeatMap
                seatCapacity={currentSchedule.seatCapacity}
                hasEngineCoverSeats={Boolean(currentSchedule.hasEngineCoverSeats)}
                bookedSeats={
                  editingBooking
                    ? bookedSeats.filter((b) => b.id !== editingBooking.id)
                    : bookedSeats
                }
                selectedSeats={selectedSeats}
                selectedSeatTotalFare={grossSeatFare}
                currentCounterColor={currentCounterColor}
                onSeatToggle={handleSeatToggle}
                counters={counters}
                readOnly={isReadOnlyViewer}
              />

              {/* Rule 1.1: Counter List Tree for Now Time Departure Logging (Strictly route- & direction-scoped) */}
              {(isRoadMode || isSupervisor || isCoordinator || isMasterAdmin || user?.role === 'booking_point') && (() => {
                const tripDirectionCounters = getCountersForScheduleBooking({
                  schedule: currentSchedule,
                  direction: currentSchedule.direction,
                  counters,
                  routes,
                  isRoadMode: false,
                }).counters;

                if (tripDirectionCounters.length === 0) return null;

                const logMap: Record<string, CounterDepartureLog> = {};
                departureLogs.forEach((l) => {
                  if (l.scheduleId === currentSchedule.id) {
                    logMap[l.counterId] = l;
                  }
                });
                const bookingStats = computeCounterBookingTimingStats(
                  currentSchedule,
                  tripDirectionCounters,
                  bookedSeats,
                  departureLogs
                );

                return (
                  <div className="mt-3 vms-seatplan-route-card rounded-2xl overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setCounterTreeOpen((v) => !v)}
                      className="w-full vms-seatplan-route-header px-3 py-2 flex items-center justify-between gap-2 cursor-pointer text-left"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Clock className="w-4 h-4 text-[#1d4ed8] dark:text-[#00f0ff] shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                            কাউন্টার ছাড়ার সময় ট্রি (Now Time)
                          </div>
                          <div className="text-[10px] font-semibold text-slate-600 dark:text-slate-300 truncate">
                            {currentSchedule.vehicleRegNo || 'গাড়ি'} · রেকর্ড:{' '}
                            {toBengaliDigits(Object.keys(logMap).length)} /{' '}
                            {toBengaliDigits(tripDirectionCounters.length)} কাউন্টার
                          </div>
                        </div>
                      </div>
                      {counterTreeOpen ? (
                        <ChevronUp className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" />
                      )}
                    </button>

                    {counterTreeOpen && (
                      <div className="p-2.5 space-y-1.5 max-h-80 overflow-y-auto">
                        {tripDirectionCounters.map((cnt) => {
                          const log = logMap[cnt.id];
                          const estMins = Number(cnt.estimatedMinutesFromOrigin || 0);
                          const estClock = addMinutesToClock12H(
                            currentSchedule.departureTime,
                            estMins
                          );
                          const stat = bookingStats[cnt.id];
                          const canRecordThis =
                            isMasterAdmin ||
                            isCoordinator ||
                            isSupervisor ||
                            (user?.role === 'booking_point' && user?.counterId === cnt.id);

                          return (
                            <button
                              key={cnt.id}
                              type="button"
                              onClick={() => setNowModalCounter(cnt)}
                              className="w-full vms-bevel-btn rounded-xl px-2.5 py-2 flex items-center justify-between gap-2 text-left cursor-pointer hover:ring-1 hover:ring-[#1d4ed8]/40 transition-all"
                            >
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className="w-2.5 h-2.5 rounded-full shrink-0"
                                    style={{ backgroundColor: cnt.seatColor }}
                                  />
                                  {getCounterSerialNumber(cnt) !== null && (
                                    <span className="min-w-[18px] h-4 px-1 rounded bg-slate-100 dark:bg-[#0b162c] border border-slate-300 dark:border-[#2a4575] text-[9.5px] font-mono font-extrabold text-slate-800 dark:text-[#5ceeff] inline-flex items-center justify-center shrink-0">
                                      {formatCounterSerial(cnt, false)}
                                    </span>
                                  )}
                                  <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                                    {cnt.name}
                                  </span>
                                  <span className="text-[10px] font-mono text-slate-500 shrink-0">
                                    ({cnt.code})
                                  </span>
                                </div>
                                <div className="flex items-center gap-2 text-[10px] font-mono text-slate-600 dark:text-slate-300 flex-wrap">
                                  <span>
                                    ETA: {estClock}
                                    {estMins > 0 ? ` (+${toBengaliDigits(estMins)}মি.)` : ''}
                                  </span>
                                  {stat &&
                                    (stat.preDepartureSeats > 0 || stat.postDepartureSeats > 0) && (
                                      <span className="text-[#1d4ed8] dark:text-[#5ceeff] font-bold">
                                        · আগে:{toBengaliDigits(stat.preDepartureSeats)} / পরে:
                                        {toBengaliDigits(stat.postDepartureSeats)}
                                      </span>
                                    )}
                                </div>
                              </div>

                              <div className="shrink-0">
                                {log ? (
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10.5px] font-mono font-extrabold ${
                                      log.status === 'delayed'
                                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                        : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-[#22ff66]'
                                    }`}
                                  >
                                    <CheckCircle className="w-3 h-3" />
                                    {log.actualDepartureTime}
                                  </span>
                                ) : (
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10.5px] font-extrabold ${
                                      canRecordThis
                                        ? 'bg-[#1d4ed8] text-white'
                                        : 'bg-slate-100 dark:bg-[#0d1c36] text-slate-500'
                                    }`}
                                  >
                                    <Timer className="w-3 h-3" />
                                    {canRecordThis ? 'Now Time' : 'দেখুন'}
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Right Column: Booking Form */}
            <div
              ref={bookingFormRef}
              className={`md:col-span-6 xl:col-span-7 bg-white dark:bg-[#0d182b] p-3 sm:p-4 rounded-2xl border shadow-2xs min-w-0 ${
                editingBooking
                  ? 'border-amber-400 ring-2 ring-amber-400/30'
                  : 'border-slate-200 dark:border-[#1e3358]'
              }`}
            >
              {editingBooking && (
                <div className="mb-2.5 px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-700 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-amber-900 dark:text-amber-200 min-w-0">
                    <Pencil className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span className="truncate">
                      এডিট মোড — টিকিট <span className="font-mono">{editingBooking.ticketNo}</span>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCancelEditBooking}
                    className="px-2 py-1 rounded-lg vms-bevel-btn vms-glow-amber text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <X className="w-3 h-3 text-amber-600 dark:text-[#ffd000]" />
                    <span className="vms-neon-label">বাতিল</span>
                  </button>
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-2.5 pb-2 border-b border-slate-200 dark:border-[#1e3358] gap-2">
                <div className="min-w-0">
                  <h3 className="font-bold text-sm sm:text-base text-slate-900 dark:text-white leading-tight">
                    {editingBooking ? 'বুকিং সংশোধন (সিট, যাত্রী ও ভাড়া)' : 'যাত্রী তথ্য ও বুকিং কনফার্মেশন'}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-tight">
                    {editingBooking
                      ? 'সিট যোগ/বিয়োগ, ভাড়া বা যাত্রীর তথ্য পরিবর্তন করে আপডেট করুন'
                      : 'আসন ও মালের ভাড়া এন্ট্রি করে বুকিং সম্পন্ন করুন'}
                  </p>
                </div>

                {/* Counter Selector - Strictly Scoped by Selected Route & Direction (UP/DOWN) in Serial Order */}
                <div className="w-full sm:w-auto sm:text-right min-w-0 shrink-0">
                  <label className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400 block mb-0.5">
                    {isRoadMode
                      ? direction === 'UP'
                        ? 'আপ রোড বুকিং কাউন্টার'
                        : 'ডাউন রোড বুকিং কাউন্টার'
                      : direction === 'UP'
                      ? `আপ কাউন্টার (${toBengaliDigits(directionCounters.length)}টি)`
                      : `ডাউন কাউন্টার (${toBengaliDigits(directionCounters.length)}টি)`}
                  </label>
                  {isRoadMode ? (
                    directionCounters.length > 1 ? (
                      <select
                        value={selectedCounterId}
                        onChange={(e) => setSelectedCounterId(e.target.value)}
                        className="w-full sm:w-auto sm:max-w-[250px] text-xs font-bold p-1.5 bg-[#eff6ff] dark:bg-[#0b1424] border border-[#bfdbfe] dark:border-[#1e3358] rounded-xl text-[#1e3a8a] dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                      >
                        {directionCounters.map((c) => (
                          <option key={c.id} value={c.id}>
                            {formatBookingCounterOptionLabel(c)}
                          </option>
                        ))}
                      </select>
                    ) : directionCounters.length === 1 ? (
                      <div
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 vms-info-chip vms-glow-blue text-xs font-extrabold max-w-full"
                        title="এই রুটের রোড বুকিং কাউন্টার"
                      >
                        <Lock className="w-3 h-3 text-[#1d4ed8] dark:text-[#22ff66] shrink-0" />
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: currentCounterColor }}
                        />
                        <span className="truncate">
                          {activeCounter?.name || (direction === 'UP' ? 'রোড (আপ)' : 'রোড (ডাউন)')}
                        </span>
                      </div>
                    ) : (
                      <span className="inline-block text-[11px] font-bold text-red-600 dark:text-rose-300 bg-red-50 dark:bg-rose-950/40 border border-red-200 dark:border-rose-700 px-2.5 py-1 rounded-lg">
                        কোনো সক্রিয় {direction === 'UP' ? 'আপ' : 'ডাউন'} রোড বুকিং কাউন্টার নেই
                      </span>
                    )
                  ) : isMasterAdmin || isModerator || isCoordinator ? (
                    directionCounters.length > 0 ? (
                      <select
                        value={selectedCounterId}
                        onChange={(e) => setSelectedCounterId(e.target.value)}
                        className="w-full sm:w-auto sm:max-w-[250px] text-xs font-bold p-1.5 bg-[#f8fafc] dark:bg-[#0b1424] border border-slate-200 dark:border-[#1e3358] rounded-xl text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                      >
                        {directionCounters.map((c) => (
                          <option key={c.id} value={c.id}>
                            {formatBookingCounterOptionLabel(c)}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="inline-block text-[11px] font-bold text-red-600 dark:text-rose-300 bg-red-50 dark:bg-rose-950/40 border border-red-200 dark:border-rose-700 px-2.5 py-1 rounded-lg">
                        এই রুটে কোনো {direction === 'UP' ? 'আপ' : 'ডাউন'} কাউন্টার ট্যাগ নেই
                      </span>
                    )
                  ) : (
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 vms-info-chip text-xs font-bold">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: currentCounterColor }}
                      />
                      <span>{activeCounter?.name || user?.counterName}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Error & Success Messages */}
              {errorMsg && (
                <div className="mb-2.5 p-2.5 bg-[#eff6ff] dark:bg-rose-950/35 text-[#1e3a8a] dark:text-rose-200 text-xs font-bold rounded-xl border border-[#1d4ed8] dark:border-rose-700 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-[#1d4ed8] dark:text-[#ff4769]" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {successMsg && (
                <div className="mb-2.5 p-2.5 bg-[#eff6ff] dark:bg-emerald-950/35 text-[#1e3a8a] dark:text-emerald-200 text-xs font-semibold rounded-xl border border-[#bfdbfe] dark:border-emerald-700 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle className="w-4 h-4 shrink-0 text-[#1d4ed8] dark:text-[#00ff7f]" />
                    <span>{successMsg}</span>
                  </div>
                  {(lastUpdatedBooking || printedBooking) && (
                    <button
                      type="button"
                      onClick={() => setPrintedBooking(lastUpdatedBooking || printedBooking)}
                      className="px-2.5 py-1 vms-bevel-btn vms-glow-blue rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <Printer className="w-3.5 h-3.5 text-[#1d63ff] dark:text-[#2b95ff]" />
                      <span className="vms-neon-label">প্রিন্ট ভিউ</span>
                    </button>
                  )}
                </div>
              )}

              <form onSubmit={handleConfirmBooking} className="space-y-2.5">
                {/* Selected Seats Banner & Seat + Cargo Fare Inputs */}
                <div className="p-2.5 sm:p-3 bg-[#f8fafc] dark:bg-[#0b1424] rounded-xl border border-slate-200 dark:border-[#1e3358] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-200 dark:border-[#1e3358] pb-2">
                    <div className="min-w-0 flex-1">
                      <span className="text-[11px] text-slate-600 dark:text-slate-300 font-semibold">নির্বাচিত আসন:</span>
                      <div className="text-sm font-black text-slate-900 dark:text-white mt-0.5">
                        {selectedSeats.length > 0 ? (
                          <div className="flex flex-wrap gap-1 items-center">
                            <span
                              className="font-mono text-xs font-black"
                              style={{ color: currentCounterColor }}
                            >
                              {selectedSeats.join(', ')}
                            </span>
                            <span className="text-[11px] text-slate-600 font-bold">
                              ({toBengaliDigits(selectedSeats.length)} টি আসন)
                            </span>
                          </div>
                        ) : parsedCargoFare > 0 ? (
                          <span className="text-[#1d4ed8] text-xs font-bold">
                            মালামাল বুকিং (আসনবিহীন)
                          </span>
                        ) : (
                          <span className="text-slate-500 text-[11px] font-normal">
                            বাস ম্যাপ থেকে আসন বা মালের ভাড়া দিন
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="text-[10.5px] text-slate-600 font-semibold block leading-tight">
                        সিট ({formatTaka(grossSeatFare)}) + মাল ({formatTaka(parsedCargoFare)})
                      </span>
                      <div className="text-base sm:text-lg font-black text-[#1d4ed8] tabular-nums leading-tight">
                        যাত্রী: {formatTaka(passengerTotalFare)}
                      </div>
                      {commissionAmount > 0 && (
                        <div className="text-[10.5px] font-bold text-[#16a34a] tabular-nums leading-tight">
                          নিট জমা: {formatTaka(currentTotalFare)}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Auto-Multiplied & Editable Seat Fare + Manual Cargo Fare Side by Side */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {/* Seat Fare Box */}
                    <div className="bg-white dark:bg-[#0d182b] p-2.5 rounded-xl border border-slate-200 dark:border-[#1e3358] shadow-xs space-y-1.5">
                      <div className="flex items-center justify-between gap-1">
                        <label className="text-xs font-black text-[#1e3a8a] dark:text-[#5ceeff] flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-[#1d4ed8] dark:bg-[#2b95ff]" />
                          <span>সিট ভাড়া (৳) {selectedSeats.length > 0 ? '*' : ''}</span>
                        </label>
                        {isManualFareOverridden && perSeatRate > 0 && selectedSeats.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              setIsManualFareOverridden(false);
                              setManualFare(String(perSeatRate * selectedSeats.length));
                            }}
                            className="text-[10px] font-bold px-2 py-0.5 vms-bevel-btn vms-glow-blue rounded cursor-pointer"
                          >
                            <span className="vms-neon-label">কাউন্টার ফিক্সড ভাড়া</span>
                          </button>
                        ) : perSeatRate > 0 ? (
                          <span className="text-[10px] font-bold vms-info-chip vms-glow-emerald px-1.5 py-0.5 tabular-nums">
                            ফিক্সড: {formatTaka(perSeatRate)}/সিট
                          </span>
                        ) : null}
                      </div>

                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-[#1d4ed8] dark:text-[#38bdf8] font-bold text-xs sm:text-sm">
                          ৳
                        </div>
                        <input
                          type="number"
                          min="0"
                          step="10"
                          value={manualFare}
                          onChange={(e) => {
                            const nextVal = e.target.value;
                            setManualFare(nextVal);
                            if (perSeatRate > 0 && selectedSeats.length > 0) {
                              setIsManualFareOverridden(nextVal !== String(perSeatRate * selectedSeats.length));
                            } else {
                              setIsManualFareOverridden(nextVal.trim() !== '');
                            }
                          }}
                          disabled={selectedSeats.length === 0}
                          placeholder={
                            selectedSeats.length === 0
                              ? 'সিট নিলে চালু হবে'
                              : multipliedRefFare > 0
                              ? String(multipliedRefFare)
                              : 'সিট ভাড়া লিখুন'
                          }
                          className="w-full pl-7 pr-2.5 py-1.5 bg-[#f8fafc] dark:bg-[#09101e] border border-slate-200 dark:border-[#1e3358] rounded-lg text-xs sm:text-sm font-bold text-slate-900 dark:text-white placeholder:text-slate-400 placeholder:font-semibold focus:ring-2 focus:ring-[#1d4ed8] focus:bg-white dark:focus:bg-[#0b1424] outline-none disabled:opacity-60 disabled:cursor-not-allowed tabular-nums"
                        />
                      </div>

                      {selectedSeats.length > 0 ? (
                        <div className="space-y-1">
                          {perSeatRate > 0 && (
                            <div className="text-[10.5px] font-bold vms-info-chip px-2 py-0.5 tabular-nums">
                              ফিক্সড: {formatTaka(perSeatRate)} × {toBengaliDigits(selectedSeats.length)} ={' '}
                              {formatTaka(multipliedRefFare)}
                            </div>
                          )}
                          {commissionPercent > 0 && (
                            <div className="text-[10px] font-bold vms-info-chip px-2 py-0.5 tabular-nums">
                              পরিশোধ: <span>{formatTaka(passengerTotalFare)}</span> ·{' '}
                              কমিশন ({toBengaliDigits(commissionPercent)}%):{' '}
                              <span>-{formatTaka(commissionAmount)}</span> ·{' '}
                              নিট: <span>{formatTaka(currentTotalFare)}</span>
                            </div>
                          )}
                        </div>
                      ) : (perSeatRate > 0 || commissionPercent > 0) ? (
                        <div className="text-[10px] font-bold vms-info-chip px-2 py-0.5 tabular-nums">
                          {perSeatRate > 0 ? `স্থায়ী ভাড়া: ${formatTaka(perSeatRate)}` : 'ভাড়া: ম্যানুয়াল'}
                          {commissionPercent > 0 ? ` · কমিশন: ${toBengaliDigits(commissionPercent)}%` : ''}
                        </div>
                      ) : null}
                    </div>

                    {/* Cargo / Goods Fare Box */}
                    <div className="bg-white dark:bg-[#0d182b] p-2.5 rounded-xl border border-slate-200 dark:border-[#1e3358] shadow-xs space-y-1.5">
                      <div className="flex items-center justify-between gap-1">
                        <label className="text-xs font-black text-[#1e3a8a] dark:text-[#5ceeff] flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-[#1e3a8a] dark:bg-[#38bdf8]" />
                          <span>মালের ভাড়া (ম্যানুয়াল ৳)</span>
                        </label>
                        <span className="text-[10px] font-bold vms-info-chip px-1.5 py-0.5">
                          ঐচ্ছিক
                        </span>
                      </div>

                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-[#1e3a8a] dark:text-[#38bdf8] font-bold text-xs sm:text-sm">
                          ৳
                        </div>
                        <input
                          type="number"
                          min="0"
                          step="10"
                          value={cargoFare}
                          onChange={(e) => setCargoFare(e.target.value)}
                          placeholder="মালের ভাড়া লিখুন (যেমন: ২০০)"
                          className="w-full pl-7 pr-2.5 py-1.5 bg-[#f8fafc] dark:bg-[#09101e] border border-slate-200 dark:border-[#1e3358] rounded-lg text-xs sm:text-sm font-bold text-slate-900 dark:text-white placeholder-slate-400 focus:ring-2 focus:ring-[#1d4ed8] focus:bg-white dark:focus:bg-[#0b1424] outline-none tabular-nums"
                        />
                      </div>

                      <div className="text-[10.5px] text-slate-500 dark:text-slate-400 leading-tight">
                        সিট বুকিংয়ের সাথে বা শুধু মালের ভাড়া যোগ করা যাবে
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                      যাত্রীর / প্রেরকের নাম
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-[#1d4ed8] dark:text-[#38bdf8]">
                        <User className="w-3.5 h-3.5" />
                      </div>
                      <input
                        type="text"
                        value={passengerName}
                        onChange={(e) => setPassengerName(e.target.value)}
                        placeholder="নাম"
                        className="w-full pl-8 pr-2 py-1.5 bg-[#f8fafc] dark:bg-[#09101e] border border-slate-200 dark:border-[#1e3358] rounded-lg text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-[#1d4ed8] focus:bg-white dark:focus:bg-[#0b1424] outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                      মোবাইল নম্বর
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-[#1d4ed8] dark:text-[#38bdf8]">
                        <Phone className="w-3.5 h-3.5" />
                      </div>
                      <input
                        type="tel"
                        value={passengerPhone}
                        onChange={(e) => setPassengerPhone(e.target.value)}
                        placeholder="০১৭xxxxxxxx"
                        className="w-full pl-8 pr-2 py-1.5 bg-[#f8fafc] dark:bg-[#09101e] border border-slate-200 dark:border-[#1e3358] rounded-lg text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-[#1d4ed8] focus:bg-white dark:focus:bg-[#0b1424] outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                      বোর্ডিং পয়েন্ট (উঠা)
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-[#1d4ed8] dark:text-[#38bdf8]">
                        <MapPin className="w-3.5 h-3.5" />
                      </div>
                      <input
                        type="text"
                        value={boardingPoint}
                        onChange={(e) => setBoardingPoint(e.target.value)}
                        placeholder={activeCounter?.name || 'কাউন্টার পয়েন্ট'}
                        className="w-full pl-8 pr-2 py-1.5 bg-[#f8fafc] dark:bg-[#09101e] border border-slate-200 dark:border-[#1e3358] rounded-lg text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-[#1d4ed8] focus:bg-white dark:focus:bg-[#0b1424] outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                      গন্তব্য (নামা)
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-[#1d4ed8] dark:text-[#38bdf8]">
                        <MapPin className="w-3.5 h-3.5" />
                      </div>
                      <input
                        type="text"
                        value={destination}
                        onChange={(e) => setDestination(e.target.value)}
                        placeholder={currentSchedule.direction === 'UP' ? 'ঢাকা' : 'মাদারীপুর'}
                        className="w-full pl-8 pr-2 py-1.5 bg-[#f8fafc] dark:bg-[#09101e] border border-slate-200 dark:border-[#1e3358] rounded-lg text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-[#1d4ed8] focus:bg-white dark:focus:bg-[#0b1424] outline-none"
                      />
                    </div>
                  </div>
                  {!isRoadMode && (isMasterAdmin || isModerator) && directionCounters.length > 1 && (
                    <div className="col-span-2">
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                        বুকিং ইস্যুকারী কাউন্টার (রুট অনুযায়ী {direction === 'UP' ? 'আপ' : 'ডাউন'} সিরিয়াল)
                      </label>
                      <select
                        value={selectedCounterId}
                        onChange={(e) => setSelectedCounterId(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-[#f8fafc] dark:bg-[#09101e] border border-slate-200 dark:border-[#1e3358] rounded-lg text-xs font-bold text-slate-900 dark:text-white focus:bg-white dark:focus:bg-[#0b1424] focus:ring-2 focus:ring-[#1d4ed8] outline-none"
                      >
                        {directionCounters.map((cnt) => (
                          <option key={cnt.id} value={cnt.id}>
                            {formatBookingCounterOptionLabel(cnt)}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {isReadOnlyViewer ? (
                  <div className="p-2.5 bg-[#eef2f7] dark:bg-[#152647] border border-[#b6c5d8] dark:border-[#4163a1] rounded-xl text-xs font-bold text-slate-900 dark:text-slate-100 text-center">
                    {isRoadMode && !canAccessRoadBooking
                      ? 'রোড বুকিং শুধুমাত্র সুপারভাইজার, চেকার, এ্যাডভাইজার, সমন্বয়ক এবং ম্যানেজারদের জন্য নির্ধারিত।'
                      : isSupervisor
                      ? 'সুপারভাইজার মোড — স্ট্যান্ডার্ড কাউন্টার বুকিং শুধুমাত্র কাউন্টার অপারেটরদের জন্য; অনুগ্রহ করে রোড বুকিং ট্যাব ব্যবহার করুন।'
                      : isAdvisor
                      ? 'এ্যাডভাইজার পরিদর্শন মোড — লাইভ সিট প্ল্যান দেখুন; শুধুমাত্র রোড বুকিং ট্যাবে বুকিং অনুমোদিত।'
                      : 'চেকার / পরিদর্শন মোড — আপনি লাইভ সিট প্ল্যান ও বুকিং তালিকা দেখতে পারবেন (বুকিং/বাতিল অনুমোদিত নয়)'}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    {editingBooking && (
                      <button
                        type="button"
                        onClick={handleCancelEditBooking}
                        disabled={bookingInProgress}
                        className="px-3 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-[#0b162c] dark:hover:bg-[#132544] text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-[#1e3358] font-bold rounded-xl text-xs cursor-pointer"
                      >
                        এডিট বাতিল
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={
                        bookingInProgress ||
                        (selectedSeats.length === 0 && parsedCargoFare <= 0) ||
                        (selectedSeats.length > 0 &&
                          multipliedRefFare <= 0 &&
                          (manualFare.trim() === '' ||
                            isNaN(Number(manualFare)) ||
                            Number(manualFare) < 0))
                      }
                      className={`flex-1 py-2.5 ${
                        editingBooking
                          ? 'bg-amber-600 hover:bg-amber-700 text-white'
                          : 'vms-seatplan-btn'
                      } font-bold rounded-xl text-sm transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer`}
                    >
                      {bookingInProgress ? (
                        editingBooking
                          ? 'বুকিং আপডেট সংরক্ষণ হচ্ছে...'
                          : 'ডাটাবেজে সুরক্ষিত বুকিং নিশ্চিত করা হচ্ছে...'
                      ) : selectedSeats.length === 0 && parsedCargoFare <= 0 ? (
                        <span>সিট নির্বাচন করুন অথবা মালের ভাড়া লিখুন</span>
                      ) : selectedSeats.length > 0 &&
                        multipliedRefFare <= 0 &&
                        (manualFare.trim() === '' || isNaN(Number(manualFare)) || Number(manualFare) < 0) ? (
                        <span>সিট ভাড়ার পরিমাণ ম্যানুয়ালী যুক্ত করুন ({toBengaliDigits(selectedSeats.length)} আসন)</span>
                      ) : (
                        <>
                          <Check className="w-4 h-4" />
                          <span>
                            {editingBooking
                              ? `পরিবর্তন সেভ ও আপডেট করুন (${
                                  selectedSeats.length > 0
                                    ? `${toBengaliDigits(selectedSeats.length)} আসন — ${formatTaka(passengerTotalFare)}`
                                    : `মাল ${formatTaka(passengerTotalFare)}`
                                })`
                              : selectedSeats.length > 0
                              ? `বুকিং কনফার্ম ও টিকিট প্রিন্ট করুন (${toBengaliDigits(selectedSeats.length)} আসন — ${formatTaka(passengerTotalFare)})`
                              : `মালামাল বুকিং কনফার্ম ও রসিদ প্রিন্ট করুন (${formatTaka(passengerTotalFare)})`}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </form>
            </div>
          </div>

          {/* Full-width Booking Records Table Below */}
          {(() => {
            const visibleBookingRecords = isBookingPointUser
              ? bookedSeats.filter(
                  (b) => Boolean(user?.counterId) && b.counterId === user?.counterId
                )
              : bookedSeats;
            const visibleSoldSeatsCount = isBookingPointUser
              ? visibleBookingRecords.reduce(
                  (sum, b) => sum + (Array.isArray(b.seatNumbers) ? b.seatNumbers.length : 0),
                  0
                )
              : currentSchedule.totalBookedSeats || 0;
            const totals = visibleBookingRecords.reduce(
              (acc, b) => {
                const p = getBookingFareParts(b);
                const tp = getBookingTicketPrintParts(b);
                acc.seat += p.seatFare;
                acc.cargo += p.cargoFare;
                acc.total += p.totalFare;
                acc.grossTotal += tp.grossTotalFare;
                return acc;
              },
              { seat: 0, cargo: 0, total: 0, grossTotal: 0 }
            );
            const showAllCounterBreakdown =
              (isSupervisor || isMasterAdmin || isModerator || isCoordinator || isAdvisor) &&
              !isBookingPointUser &&
              bookedSeats.length > 0;
            const counterBreakdownRows = showAllCounterBreakdown
              ? (() => {
                  const map = new Map<
                    string,
                    {
                      counterId: string;
                      counterName: string;
                      counterCode: string;
                      color: string;
                      seats: string[];
                      seatFare: number;
                      cargoFare: number;
                      totalFare: number;
                      ticketCount: number;
                    }
                  >();
                  for (const b of bookedSeats) {
                    if (b.status !== 'booked') continue;
                    const cnt = counters.find((c) => c.id === b.counterId);
                    const fp = getBookingFareParts(b);
                    const key = b.counterId || b.counterName || 'counter';
                    const row = map.get(key) || {
                      counterId: key,
                      counterName: cnt?.name || b.counterName || 'কাউন্টার',
                      counterCode: cnt?.code || '',
                      color: cnt?.seatColor || b.counterColor || '#1d4ed8',
                      seats: [],
                      seatFare: 0,
                      cargoFare: 0,
                      totalFare: 0,
                      ticketCount: 0,
                    };
                    row.seats.push(...(Array.isArray(b.seatNumbers) ? b.seatNumbers : []));
                    row.seatFare += fp.seatFare;
                    row.cargoFare += fp.cargoFare;
                    row.totalFare += fp.totalFare;
                    row.ticketCount += 1;
                    map.set(key, row);
                  }
                  return Array.from(map.values()).sort((a, b) => b.seats.length - a.seats.length);
                })()
              : [];
            return (
              <div className="space-y-3">
                {showAllCounterBreakdown && counterBreakdownRows.length > 0 && (
                  <div className="vms-seatplan-route-card rounded-2xl overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setCounterSummaryOpen((prev) => !prev)}
                      className="w-full vms-seatplan-route-header flex items-center justify-between gap-2 text-left cursor-pointer"
                    >
                      <div className="min-w-0">
                        <h3 className="font-extrabold text-xs sm:text-sm truncate text-slate-900 dark:text-white">
                          সকল কাউন্টারের সিট বুকিং সংখ্যা ও টাকার হিসাব ({toBengaliDigits(counterBreakdownRows.length)} কাউন্টার)
                        </h3>
                        <p className="text-[10.5px] text-slate-600 dark:text-[#7cc4ff] mt-0.5 tabular-nums truncate">
                          মোট সিট: <strong className="text-slate-900 dark:text-white">{toBengaliDigits(visibleSoldSeatsCount)} টি</strong> ·{' '}
                          মোট জমা: <strong className="text-emerald-700 dark:text-[#22ff66]">{formatTaka(totals.total)}</strong>
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="px-2 py-0.5 vms-info-chip text-[10px] font-extrabold tabular-nums">
                          {counterSummaryOpen ? 'লুকান' : 'দেখুন'}
                        </span>
                        {counterSummaryOpen ? (
                          <ChevronUp className="w-4 h-4 text-slate-700 dark:text-white" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-slate-700 dark:text-white" />
                        )}
                      </div>
                    </button>

                    {counterSummaryOpen && (
                      <div className="overflow-x-auto border-t border-[#b6c5d8] dark:border-[#4163a1]">
                        <table className="w-full text-left text-[11px] border-collapse tabular-nums">
                          <thead>
                            <tr className="font-bold">
                              <th className="!py-1.5 !px-2">কাউন্টার</th>
                              <th className="!py-1.5 !px-2">বুকড সিটসমূহ</th>
                              <th className="!py-1.5 !px-2 text-center">সিট সংখ্যা</th>
                              <th className="!py-1.5 !px-2 text-right">সিট ভাড়া</th>
                              <th className="!py-1.5 !px-2 text-right">মাল ভাড়া</th>
                              <th className="!py-1.5 !px-2 text-right">মোট টাকা</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#b6c5d8] dark:divide-[#4163a1]">
                            {counterBreakdownRows.map((row) => (
                              <tr
                                key={row.counterId}
                                className="odd:bg-white even:bg-[#f1f5f9] dark:odd:bg-[#0f1d36] dark:even:bg-[#132544] hover:bg-[#eff6ff] dark:hover:bg-[#1a3158]"
                              >
                                <td className="!py-1.5 !px-2 border-r border-[#b6c5d8] dark:border-[#4163a1] font-bold text-slate-900 dark:text-white">
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      className="w-2.5 h-2.5 rounded-full shrink-0 border border-black/15"
                                      style={{ backgroundColor: row.color }}
                                    />
                                    <span className="truncate">{row.counterName}</span>
                                    {row.counterCode && (
                                      <span className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400">
                                        ({row.counterCode})
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="!py-1.5 !px-2 border-r border-[#b6c5d8] dark:border-[#4163a1] font-mono font-bold text-slate-800 dark:text-slate-200">
                                  {row.seats.length > 0 ? row.seats.join(', ') : 'শুধু মালামাল'}
                                </td>
                                <td className="!py-1.5 !px-2 border-r border-[#b6c5d8] dark:border-[#4163a1] text-center font-black text-[#1d4ed8] dark:text-[#5ceeff]">
                                  {toBengaliDigits(row.seats.length)} টি
                                </td>
                                <td className="!py-1.5 !px-2 border-r border-[#b6c5d8] dark:border-[#4163a1] text-right font-semibold text-slate-900 dark:text-slate-200 whitespace-nowrap">
                                  {formatTaka(row.seatFare)}
                                </td>
                                <td className="!py-1.5 !px-2 border-r border-[#b6c5d8] dark:border-[#4163a1] text-right font-semibold text-slate-900 dark:text-slate-200 whitespace-nowrap">
                                  {formatTaka(row.cargoFare)}
                                </td>
                                <td className="!py-1.5 !px-2 text-right font-black text-[#00a854] dark:text-[#00ff7f] whitespace-nowrap">
                                  {formatTaka(row.totalFare)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr className="bg-[#eff6ff] dark:bg-[#152647] border-t-2 border-[#bfdbfe] dark:border-[#4163a1] font-black text-[#1e3a8a] dark:text-white">
                              <td colSpan={2} className="!py-1.5 !px-2 text-right border-r border-[#bfdbfe] dark:border-[#4163a1]">
                                সর্বমোট ({toBengaliDigits(counterBreakdownRows.length)} কাউন্টার):
                              </td>
                              <td className="!py-1.5 !px-2 text-center border-r border-[#bfdbfe] dark:border-[#4163a1]">
                                {toBengaliDigits(visibleSoldSeatsCount)} টি
                              </td>
                              <td className="!py-1.5 !px-2 text-right border-r border-[#bfdbfe] dark:border-[#4163a1] whitespace-nowrap">
                                {formatTaka(totals.seat)}
                              </td>
                              <td className="!py-1.5 !px-2 text-right border-r border-[#bfdbfe] dark:border-[#4163a1] whitespace-nowrap">
                                {formatTaka(totals.cargo)}
                              </td>
                              <td className="!py-1.5 !px-2 text-right text-[#00a854] dark:text-[#00ff7f] whitespace-nowrap">
                                {formatTaka(totals.total)}
                              </td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    )}
                  </div>
                )}

              <div className="vms-seatplan-route-card rounded-2xl overflow-hidden">
                <div className="vms-seatplan-route-header">
                  <div className="min-w-0">
                    <h3 className="font-extrabold text-xs sm:text-sm truncate text-slate-900 dark:text-white">
                      {isBookingPointUser
                        ? 'নিজস্ব কাউন্টারের বুকিং রেকর্ড'
                        : 'এই ট্রিপের বুকিং রেকর্ড'}{' '}
                      ({toBengaliDigits(visibleBookingRecords.length)} টি টিকিট/রসিদ)
                    </h3>
                    <p className="text-[10.5px] text-slate-600 dark:text-slate-300 mt-0.5 tabular-nums truncate">
                      মোট বিক্রিত আসন: <strong className="text-slate-900 dark:text-white">{toBengaliDigits(visibleSoldSeatsCount)} টি</strong> ·{' '}
                      নিট সিট ভাড়া: <strong>{formatTaka(totals.seat)}</strong> ·{' '}
                      মালের ভাড়া: <strong>{formatTaka(totals.cargo)}</strong> ·{' '}
                      নিট জমা: <strong className="text-emerald-700 dark:text-[#22ff66]">{formatTaka(totals.total)}</strong>
                      {totals.grossTotal > totals.total && (
                        <> · যাত্রী আদায়: <strong>{formatTaka(totals.grossTotal)}</strong></>
                      )}
                    </p>
                  </div>
                </div>

                {visibleBookingRecords.length === 0 ? (
                  <div className="text-center py-6 text-xs text-slate-500">
                    {isBookingPointUser
                      ? 'এই গাড়িতে আপনার কাউন্টারের কোনো আসন বা মালামাল বুকিং নেই।'
                      : 'এখনও কোনো আসন বা মালামাল বুকিং হয়নি।'}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11px] border-collapse">
                      <thead>
                        <tr className="font-bold">
                          <th className="!py-1.5 !px-1.5 sm:!px-2">টিকিট নং</th>
                          <th className="!py-1.5 !px-1.5 sm:!px-2">কাউন্টার</th>
                          <th className="!py-1.5 !px-1.5 sm:!px-2">যাত্রী ও ফোন</th>
                          <th className="!py-1.5 !px-1.5 sm:!px-2">সিট নম্বর / ধরন</th>
                          <th className="!py-1.5 !px-1.5 sm:!px-2 text-right">সিট ভাড়া</th>
                          <th className="!py-1.5 !px-1.5 sm:!px-2 text-right">মালের ভাড়া</th>
                          <th className="!py-1.5 !px-1.5 sm:!px-2 text-right">মোট টাকা</th>
                          <th className="!py-1.5 !px-1.5 sm:!px-2 text-right">অ্যাকশন</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#b6c5d8] dark:divide-[#4163a1]">
                        {visibleBookingRecords.map((b) => {
                          const fp = getBookingTicketPrintParts(b);
                          const ticketParts = String(b.ticketNo || '').split('-');
                          const ticketCode = ticketParts.length >= 2 ? ticketParts[ticketParts.length - 1] : b.ticketNo;
                          const ticketPrefix = ticketParts.length >= 2 ? ticketParts.slice(0, -1).join('-') : '';
                          return (
                            <tr key={b.id} className="odd:bg-white even:bg-[#f1f5f9] hover:bg-[#eff6ff] transition-colors">
                              <td className="!py-1 !px-1.5 sm:!px-2 font-mono text-slate-900 border-r border-slate-200 align-middle max-w-[88px]">
                                {ticketPrefix ? (
                                  <div className="flex flex-col leading-none gap-0.5">
                                    <span className="text-[8.5px] font-semibold text-slate-500 truncate">{ticketPrefix}</span>
                                    <span className="text-[11px] font-black text-slate-900 dark:text-white">{ticketCode}</span>
                                  </div>
                                ) : (
                                  <span className="text-[11px] font-bold break-all leading-tight">{b.ticketNo}</span>
                                )}
                              </td>
                              <td className="!py-1 !px-1.5 sm:!px-2 border-r border-slate-200 align-middle max-w-[125px]">
                                <div className="flex items-center gap-1 min-w-0">
                                  <span
                                    className="w-2 h-2 rounded-full shrink-0"
                                    style={{ backgroundColor: b.counterColor }}
                                  />
                                  <span className="font-semibold text-slate-800 leading-tight truncate">{b.counterName}</span>
                                </div>
                              </td>
                              <td className="!py-1 !px-1.5 sm:!px-2 border-r border-slate-200 align-middle">
                                <div className="font-medium text-slate-900 leading-tight">{b.passengerName}</div>
                                {b.passengerPhone && (
                                  <div className="text-[9.5px] text-slate-500 font-mono leading-tight">{b.passengerPhone}</div>
                                )}
                              </td>
                              <td className="!py-1 !px-1.5 sm:!px-2 border-r border-slate-200 align-middle max-w-[150px]">
                                {b.seatNumbers.length > 0 ? (
                                  <span className="font-mono text-[11px] font-extrabold text-slate-900 dark:text-white leading-tight">
                                    {b.seatNumbers.join(', ')}
                                  </span>
                                ) : (
                                  <span className="text-[10.5px] font-bold text-[#1e3a8a] dark:text-[#5ceeff]">
                                    মালামাল
                                  </span>
                                )}
                              </td>
                              <td className="!py-1 !px-1.5 sm:!px-2 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap border-r border-slate-200 align-middle">
                                <div>{formatTaka(fp.grossSeatFare)}</div>
                                {fp.commissionAmount > 0 && (
                                  <div className="text-[9.5px] text-[#16a34a] leading-tight">
                                    নিট {formatTaka(fp.netSeatFare)} (-{toBengaliDigits(fp.commissionPercent)}%)
                                  </div>
                                )}
                              </td>
                              <td className="!py-1 !px-1.5 sm:!px-2 text-right font-semibold text-[#1e3a8a] tabular-nums whitespace-nowrap border-r border-slate-200 align-middle">
                                {formatTaka(fp.cargoFare)}
                              </td>
                              <td className="!py-1 !px-1.5 sm:!px-2 text-right font-black text-[#1d4ed8] tabular-nums whitespace-nowrap border-r border-slate-200 align-middle">
                                <div>{formatTaka(fp.grossTotalFare)}</div>
                                {fp.commissionAmount > 0 && (
                                  <div className="text-[9.5px] font-bold text-[#16a34a] leading-tight">
                                    জমা {formatTaka(fp.netTotalFare)}
                                  </div>
                                )}
                              </td>
                              <td className="!py-1 !px-1.5 sm:!px-2 text-right whitespace-nowrap align-middle">
                                <div className="inline-flex items-center justify-end gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setPrintedBooking(b)}
                                    className="p-1 vms-bevel-btn vms-glow-blue rounded-md transition-colors cursor-pointer"
                                    title="থার্মাল টিকিট প্রিন্ট করুন"
                                  >
                                    <Printer className="w-3.5 h-3.5 text-[#1d63ff] dark:text-[#2b95ff]" />
                                  </button>
                                  {!isReadOnlyViewer &&
                                    (isRoadMode
                                      ? roadCounterIds.has(b.counterId)
                                      : isMasterAdmin ||
                                        isModerator ||
                                        isCoordinator ||
                                        b.counterId === user?.counterId) && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => handleStartEditBooking(b)}
                                        className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${
                                          editingBooking?.id === b.id
                                            ? 'vms-tab-selected vms-glow-amber'
                                            : 'vms-bevel-btn vms-glow-amber'
                                        }`}
                                        title="সিট বা ভাড়া এডিট করুন"
                                      >
                                        <Pencil className="w-3 h-3 text-[#d97706] dark:text-[#ffd000]" />
                                        <span className="vms-neon-label">এডিট</span>
                                      </button>

                                      {confirmCancelBookingId === b.id ? (
                                        <div className="inline-flex items-center gap-1">
                                          <button
                                            type="button"
                                            onClick={async () => {
                                              try {
                                                await api.cancelBooking(b.id);
                                                if (editingBooking?.id === b.id) {
                                                  handleCancelEditBooking();
                                                }
                                                setConfirmCancelBookingId(null);
                                                setSuccessMsg(`টিকিট নং ${b.ticketNo} বাতিল করা হয়েছে।`);
                                                await fetchScheduleDetails(currentSchedule.id);
                                              } catch (err: any) {
                                                setErrorMsg(err?.message || 'বুকিং বাতিল করা যায়নি।');
                                                setConfirmCancelBookingId(null);
                                              }
                                            }}
                                            className="px-1.5 py-0.5 bg-rose-600 hover:bg-rose-700 text-white border border-rose-700 rounded-md text-[10px] font-bold cursor-pointer"
                                          >
                                            নিশ্চিত?
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setConfirmCancelBookingId(null)}
                                            className="px-1.5 py-0.5 vms-bevel-btn rounded-md text-[10px] font-bold cursor-pointer"
                                          >
                                            <span className="vms-neon-label">না</span>
                                          </button>
                                        </div>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => setConfirmCancelBookingId(b.id)}
                                          className="px-1.5 py-0.5 vms-bevel-btn vms-glow-rose rounded-md transition-colors text-[10px] font-bold cursor-pointer"
                                          title="বাতিল করুন"
                                        >
                                          <span className="vms-neon-label">বাতিল</span>
                                        </button>
                                      )}
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="bg-[#eff6ff] dark:bg-[#0d1d38] border-t-2 border-[#bfdbfe] dark:border-[#1e3358] font-black text-[#1e3a8a] dark:text-white">
                          <td colSpan={4} className="!py-1.5 !px-2 text-right border-r border-[#bfdbfe] dark:border-[#1e3358]">
                            সর্বমোট নিট জমা হিসাব:
                          </td>
                          <td className="!py-1.5 !px-2 text-right text-[#1e3a8a] dark:text-[#5ceeff] tabular-nums whitespace-nowrap border-r border-[#bfdbfe] dark:border-[#1e3358]">
                            {formatTaka(totals.seat)}
                          </td>
                          <td className="!py-1.5 !px-2 text-right text-[#1e3a8a] dark:text-[#ffd000] tabular-nums whitespace-nowrap border-r border-[#bfdbfe] dark:border-[#1e3358]">
                            {formatTaka(totals.cargo)}
                          </td>
                          <td className="!py-1.5 !px-2 text-right text-[#1d4ed8] dark:text-[#00ff7f] tabular-nums whitespace-nowrap border-r border-[#bfdbfe] dark:border-[#1e3358]">
                            {formatTaka(totals.total)}
                          </td>
                          <td />
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </div>
              </div>
            );
          })()}

          {/* Printable / PDF Seat Plan & Counter Booking Manifest (Pure Inline HEX) */}
          {(() => {
            const normalizedCapacity = normalizeSeatCapacity(currentSchedule.seatCapacity);
            const showEx1 = hasEx1Seat(normalizedCapacity);
            const showEngineCover =
              supportsEngineCover(normalizedCapacity) && Boolean(currentSchedule.hasEngineCoverSeats);
            const effectiveTotal = getEffectiveSeatCapacity(normalizedCapacity, showEngineCover);
            const standardRowLetters = getStandardRowLetters(normalizedCapacity);
            const rearRowConfig = getRearRowConfig(normalizedCapacity);

            const getPrintableCounterLabel = (rawName: string) => {
              const trimmed = String(rawName || '').trim();
              if (
                trimmed.startsWith('রোড বুকিং') ||
                trimmed.toLowerCase().includes('road booking')
              ) {
                return 'রোড বুকিং';
              }
              return trimmed || 'কাউন্টার';
            };

            const seatPrintMap = new Map<
              string,
              {
                counterName: string;
                color: string;
                perSeatFare: number;
                passengerName: string;
              }
            >();

            const counterSummaryMap = new Map<
              string,
              {
                counterId: string;
                counterName: string;
                color: string;
                seats: string[];
                seatFare: number;
                cargoFare: number;
                totalFare: number;
                ticketCount: number;
              }
            >();

            let grandSeatFare = 0;
            let grandCargoFare = 0;
            let grandNetTotal = 0;
            let grandGrossTotal = 0;
            let busBookedSeatCount = 0;
            let manifestSeatCount = 0;

            const printableManifestBookings = isBookingPointUser
              ? bookedSeats.filter(
                  (b) =>
                    b.status === 'booked' &&
                    Boolean(user?.counterId) &&
                    b.counterId === user?.counterId
                )
              : bookedSeats.filter((b) => b.status === 'booked');

            for (const b of bookedSeats) {
              if (b.status !== 'booked') continue;
              const counter = counters.find((c) => c.id === b.counterId);
              const color = counter?.seatColor || b.counterColor || '#1d4ed8';
              const rawCounterName = counter?.name || b.counterName || 'কাউন্টার';
              const cName = getPrintableCounterLabel(rawCounterName);
              const fp = getBookingTicketPrintParts(b);
              const fareParts = getBookingFareParts(b);
              const seatsArr = Array.isArray(b.seatNumbers) ? b.seatNumbers : [];
              const rawSeatTotal = fp.grossSeatFare > 0 ? fp.grossSeatFare : fareParts.seatFare;
              const seatPrice =
                seatsArr.length > 0 && rawSeatTotal > 0
                  ? Math.round(rawSeatTotal / seatsArr.length)
                  : 0;

              busBookedSeatCount += seatsArr.length;

              for (const sId of seatsArr) {
                seatPrintMap.set(sId, {
                  counterName: cName,
                  color,
                  perSeatFare: seatPrice,
                  passengerName: b.passengerName || '',
                });
              }

              const includeInCounterSummary =
                !isBookingPointUser || (Boolean(user?.counterId) && b.counterId === user?.counterId);

              if (includeInCounterSummary) {
                grandSeatFare += fareParts.seatFare;
                grandCargoFare += fareParts.cargoFare;
                grandNetTotal += fareParts.totalFare;
                grandGrossTotal += fp.grossTotalFare;
                manifestSeatCount += seatsArr.length;

                const summaryKey = b.counterId || cName;
                const existing = counterSummaryMap.get(summaryKey) || {
                  counterId: summaryKey,
                  counterName: cName,
                  color,
                  seats: [],
                  seatFare: 0,
                  cargoFare: 0,
                  totalFare: 0,
                  ticketCount: 0,
                };
                existing.seats.push(...seatsArr);
                existing.seatFare += fareParts.seatFare;
                existing.cargoFare += fareParts.cargoFare;
                existing.totalFare += fareParts.totalFare;
                existing.ticketCount += 1;
                counterSummaryMap.set(summaryKey, existing);
              }
            }

            const counterSummaryList = Array.from(counterSummaryMap.values());
            const checkerHasAny =
              typeof currentSchedule.checkerCounterSeats === 'number' ||
              typeof currentSchedule.checkerRoadSeats === 'number';
            const chkCnt = Number(currentSchedule.checkerCounterSeats || 0);
            const chkRd = Number(currentSchedule.checkerRoadSeats || 0);

            const renderPrintSeatBox = (seatId: string, compactEngine = false) => {
              const info = seatPrintMap.get(seatId);
              const booked = Boolean(info);
              return (
                <div
                  key={seatId}
                  style={{
                    border: booked ? `2px solid ${info!.color}` : '1px solid #94a3b8',
                    borderRadius: '4px',
                    backgroundColor: booked ? '#eff6ff' : '#ffffff',
                    padding: compactEngine ? '3px 3px 4px 3px' : '4px 3px 5px 3px',
                    minHeight: compactEngine ? (booked ? '42px' : '24px') : '50px',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: booked ? 'space-between' : 'center',
                    gap: '2px',
                    textAlign: 'center',
                    boxSizing: 'border-box',
                  }}
                >
                  {/* Line 1: Seat Number */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '3px',
                      lineHeight: 1.2,
                    }}
                  >
                    {booked && (
                      <span
                        style={{
                          width: '6px',
                          height: '6px',
                          borderRadius: '999px',
                          backgroundColor: info!.color,
                          display: 'inline-block',
                          flexShrink: 0,
                        }}
                      />
                    )}
                    <span
                      style={{
                        fontSize: compactEngine ? '10px' : '11.5px',
                        fontWeight: 900,
                        color: booked ? '#0f172a' : '#475569',
                        lineHeight: 1.2,
                      }}
                    >
                      {seatId}
                    </span>
                  </div>

                  {/* Line 2: Direct Counter Name (or খালি) */}
                  {booked ? (
                    <div
                      style={{
                        fontSize: compactEngine ? '8px' : '8.8px',
                        fontWeight: 700,
                        color: '#1e3a8a',
                        lineHeight: 1.25,
                        maxWidth: '100%',
                        wordBreak: 'break-word',
                        overflowWrap: 'break-word',
                      }}
                    >
                      {info!.counterName}
                    </div>
                  ) : (
                    !compactEngine && (
                      <div
                        style={{
                          fontSize: '8.5px',
                          fontWeight: 600,
                          color: '#94a3b8',
                          lineHeight: 1.25,
                        }}
                      >
                        খালি
                      </div>
                    )
                  )}

                  {/* Line 3: Seat Fare Amount */}
                  {booked && (
                    <div
                      style={{
                        fontSize: compactEngine ? '9.5px' : '10.8px',
                        fontWeight: 900,
                        color: info!.perSeatFare > 0 ? '#15803d' : '#475569',
                        lineHeight: 1.25,
                        paddingBottom: '1px',
                      }}
                    >
                      {info!.perSeatFare > 0 ? `৳${toBengaliDigits(info!.perSeatFare)}` : 'বুকড'}
                    </div>
                  )}
                </div>
              );
            };

            return (
              <div className="hidden print:block" aria-hidden="true">
                <div
                  id="printable-booking-seat-plan"
                  style={{
                    backgroundColor: '#ffffff',
                    color: '#0f172a',
                    padding: '12px',
                    fontFamily: "'Noto Sans Bengali', 'Plus Jakarta Sans', Arial, sans-serif",
                    fontSize: '11px',
                    lineHeight: 1.35,
                  }}
                >
                  {/* Top Header with Company Logo Before Company Name */}
                  <div
                    style={{
                      borderBottom: '2px solid #1e3a8a',
                      paddingBottom: '8px',
                      marginBottom: '10px',
                      textAlign: 'center',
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
                        alt={user?.company?.name || 'কোম্পানি'}
                        style={{
                          width: '32px',
                          height: '32px',
                          objectFit: 'contain',
                          borderRadius: '6px',
                          border: '1px solid #cbd5e1',
                          backgroundColor: '#ffffff',
                          flexShrink: 0,
                        }}
                      />
                      <div
                        style={{
                          fontSize: '19px',
                          fontWeight: 900,
                          color: '#1e3a8a',
                          lineHeight: 1.2,
                        }}
                      >
                        {user?.company?.name || 'কাউন্টার টিকেটিং ও বাস সার্ভিস'}
                      </div>
                    </div>
                    <div
                      style={{
                        fontSize: '12px',
                        fontWeight: 700,
                        color: '#0f172a',
                        marginTop: '2px',
                      }}
                    >
                      সিট প্ল্যান ও কাউন্টার বুকিং রিপোর্ট —{' '}
                      {currentSchedule.direction === 'UP' ? 'আপ ট্রিপ' : 'ডাউন ট্রিপ'}
                    </div>
                  </div>

                  {/* Trip, Vehicle, Supervisor, Driver & Checker Meta Grid */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                      gap: '6px',
                      padding: '8px',
                      backgroundColor: '#f8fafc',
                      border: '1px solid #cbd5e1',
                      borderRadius: '6px',
                      marginBottom: '10px',
                      fontSize: '11px',
                    }}
                  >
                    <div>
                      <span style={{ color: '#475569' }}>গাড়ি নং: </span>
                      <strong style={{ color: '#b91c1c' }}>
                        {currentSchedule.vehicleRegNo || 'অনির্ধারিত'}
                      </strong>
                    </div>
                    <div>
                      <span style={{ color: '#475569' }}>সুপারভাইজার: </span>
                      <strong>
                        {currentSchedule.supervisor || 'অনির্ধারিত'}
                        {currentSchedule.supervisorPhone ? ` (${currentSchedule.supervisorPhone})` : ''}
                      </strong>
                    </div>
                    <div>
                      <span style={{ color: '#475569' }}>ড্রাইভার: </span>
                      <strong>{currentSchedule.driver || 'অনির্ধারিত'}</strong>
                    </div>
                    <div>
                      <span style={{ color: '#475569' }}>রুট: </span>
                      <strong>
                        {formatCompactRouteDisplay(currentSchedule.routeNumber, currentSchedule.routeName)}
                      </strong>
                    </div>
                    <div>
                      <span style={{ color: '#475569' }}>তারিখ ও সময়: </span>
                      <strong>
                        {formatBengaliDate(currentSchedule.date)} ·{' '}
                        {formatTime12Hour(currentSchedule.departureTime)}
                      </strong>
                    </div>
                    <div>
                      <span style={{ color: '#475569' }}>ট্রিপ নং: </span>
                      <strong>
                        {currentSchedule.tripNo}
                        {currentSchedule.tripSequenceLabel ? ` (${currentSchedule.tripSequenceLabel})` : ''}
                      </strong>
                    </div>
                    <div>
                      <span style={{ color: '#475569' }}>মোট আসন: </span>
                      <strong>{toBengaliDigits(effectiveTotal)} টি</strong>
                    </div>
                    <div>
                      <span style={{ color: '#475569' }}>বুকড / খালি: </span>
                      <strong style={{ color: '#15803d' }}>
                        {toBengaliDigits(busBookedSeatCount)} বুকড
                      </strong>{' '}
                      / <strong>{toBengaliDigits(Math.max(0, effectiveTotal - busBookedSeatCount))} খালি</strong>
                    </div>
                    <div>
                      <span style={{ color: '#475569' }}>চেকার তথ্য: </span>
                      <strong>
                        {checkerHasAny
                          ? `কাউ ${toBengaliDigits(chkCnt)} + রোড ${toBengaliDigits(chkRd)} = ${toBengaliDigits(chkCnt + chkRd)}`
                          : '—'}
                      </strong>
                    </div>
                  </div>

                  {/* Two-Column Body: Visual Bus Seat Plan + Counter-wise Booking Summary */}
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'row',
                      alignItems: 'flex-start',
                      gap: '12px',
                      marginBottom: '10px',
                    }}
                  >
                    {/* Visual Bus Seat Map */}
                    <div
                      style={{
                        width: '47%',
                        flexShrink: 0,
                        border: '1.5px solid #1e3a8a',
                        borderRadius: '8px',
                        padding: '8px',
                        backgroundColor: '#ffffff',
                        boxSizing: 'border-box',
                      }}
                    >
                      <div
                        style={{
                          textAlign: 'center',
                          fontSize: '11.5px',
                          fontWeight: 800,
                          color: '#1e3a8a',
                          borderBottom: '1px solid #cbd5e1',
                          paddingBottom: '4px',
                          marginBottom: '6px',
                        }}
                      >
                        বাস সিট প্ল্যান ({toBengaliDigits(effectiveTotal)} আসন)
                      </div>

                      {/* Front Cabin Row */}
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          justifyContent: 'space-between',
                          gap: '4px',
                          paddingBottom: '6px',
                          marginBottom: '6px',
                          borderBottom: '1.5px solid #94a3b8',
                        }}
                      >
                        <div style={{ width: '76px', flexShrink: 0 }}>
                          {showEx1 ? (
                            renderPrintSeatBox('EX-1')
                          ) : (
                            <div
                              style={{
                                border: '1px solid #cbd5e1',
                                borderRadius: '4px',
                                padding: '6px 4px',
                                textAlign: 'center',
                                fontSize: '9px',
                                fontWeight: 700,
                                backgroundColor: '#f8fafc',
                                color: '#475569',
                              }}
                            >
                              দরজা
                            </div>
                          )}
                        </div>

                        {showEngineCover ? (
                          <div
                            style={{
                              flex: 1,
                              border: '1px solid #cbd5e1',
                              borderRadius: '4px',
                              padding: '3px',
                              backgroundColor: '#f8fafc',
                            }}
                          >
                            <div
                              style={{
                                textAlign: 'center',
                                fontSize: '7.5px',
                                fontWeight: 800,
                                color: '#1e3a8a',
                                marginBottom: '2px',
                              }}
                            >
                              ইঞ্জিন কাভার
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                              {ENGINE_COVER_SEAT_PAIRS.map(([l, r]) => (
                                <div
                                  key={`${l}-${r}`}
                                  style={{
                                    display: 'grid',
                                    gridTemplateColumns: '1fr 1fr',
                                    gap: '2px',
                                  }}
                                >
                                  {renderPrintSeatBox(l, true)}
                                  {renderPrintSeatBox(r, true)}
                                </div>
                              ))}
                            </div>
                          </div>
                        ) : (
                          <div
                            style={{
                              fontSize: '9px',
                              fontWeight: 700,
                              color: '#475569',
                              padding: '6px 8px',
                              backgroundColor: '#f1f5f9',
                              borderRadius: '4px',
                            }}
                          >
                            সামনে
                          </div>
                        )}

                        <div
                          style={{
                            width: '62px',
                            flexShrink: 0,
                            border: '1px solid #94a3b8',
                            borderRadius: '4px',
                            padding: '6px 4px',
                            textAlign: 'center',
                            backgroundColor: '#f1f5f9',
                            fontSize: '9px',
                            fontWeight: 800,
                            color: '#0f172a',
                          }}
                        >
                          চালক
                        </div>
                      </div>

                      {/* Standard Rows (2 Left - Aisle - 2 Right) */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        {standardRowLetters.map((row) => (
                          <div
                            key={row}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            <div
                              style={{
                                flex: 1,
                                display: 'grid',
                                gridTemplateColumns: '1fr 1fr',
                                gap: '4px',
                              }}
                            >
                              {renderPrintSeatBox(`${row}1`)}
                              {renderPrintSeatBox(`${row}2`)}
                            </div>
                            <div
                              style={{
                                width: '14px',
                                textAlign: 'center',
                                fontSize: '9px',
                                fontWeight: 700,
                                color: '#64748b',
                                flexShrink: 0,
                              }}
                            >
                              {row}
                            </div>
                            <div
                              style={{
                                flex: 1,
                                display: 'grid',
                                gridTemplateColumns: '1fr 1fr',
                                gap: '4px',
                              }}
                            >
                              {renderPrintSeatBox(`${row}3`)}
                              {renderPrintSeatBox(`${row}4`)}
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* Rear Row */}
                      {rearRowConfig && (
                        <div
                          style={{
                            marginTop: '5px',
                            paddingTop: '5px',
                            borderTop: '1px solid #cbd5e1',
                          }}
                        >
                          {rearRowConfig.mode === 'four_split' &&
                          rearRowConfig.left &&
                          rearRowConfig.right ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <div
                                style={{
                                  flex: 1,
                                  display: 'grid',
                                  gridTemplateColumns: '1fr 1fr',
                                  gap: '4px',
                                }}
                              >
                                {rearRowConfig.left.map((s) => renderPrintSeatBox(s))}
                              </div>
                              <div
                                style={{
                                  width: '14px',
                                  textAlign: 'center',
                                  fontSize: '9px',
                                  fontWeight: 700,
                                  color: '#64748b',
                                }}
                              >
                                {rearRowConfig.rowLetter}
                              </div>
                              <div
                                style={{
                                  flex: 1,
                                  display: 'grid',
                                  gridTemplateColumns: '1fr 1fr',
                                  gap: '4px',
                                }}
                              >
                                {rearRowConfig.right.map((s) => renderPrintSeatBox(s))}
                              </div>
                            </div>
                          ) : (
                            <div
                              style={{
                                display: 'grid',
                                gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
                                gap: '3px',
                              }}
                            >
                              {rearRowConfig.seats.map((s) => renderPrintSeatBox(s))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Counter-wise Booking Summary Table */}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          backgroundColor: '#1e3a8a',
                          color: '#ffffff',
                          padding: '5px 8px',
                          fontSize: '11.5px',
                          fontWeight: 800,
                          borderRadius: '4px 4px 0 0',
                        }}
                      >
                        কাউন্টার ভিত্তিক সিট ও ভাড়ার সারসংক্ষেপ ({toBengaliDigits(counterSummaryList.length)} কাউন্টার)
                      </div>
                      <table
                        style={{
                          width: '100%',
                          borderCollapse: 'collapse',
                          border: '1px solid #cbd5e1',
                          fontSize: '10px',
                        }}
                      >
                        <thead>
                          <tr style={{ backgroundColor: '#eff6ff', color: '#1e3a8a', fontWeight: 800 }}>
                            <th style={{ border: '1px solid #cbd5e1', padding: '4px', textAlign: 'left' }}>
                              কাউন্টার
                            </th>
                            <th style={{ border: '1px solid #cbd5e1', padding: '4px', textAlign: 'left' }}>
                              বুকড সিটসমূহ
                            </th>
                            <th style={{ border: '1px solid #cbd5e1', padding: '4px', textAlign: 'center' }}>
                              সিট
                            </th>
                            <th style={{ border: '1px solid #cbd5e1', padding: '4px', textAlign: 'right' }}>
                              মাল
                            </th>
                            <th style={{ border: '1px solid #cbd5e1', padding: '4px', textAlign: 'right' }}>
                              নিট জমা
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {counterSummaryList.length === 0 ? (
                            <tr>
                              <td
                                colSpan={5}
                                style={{
                                  border: '1px solid #cbd5e1',
                                  padding: '12px',
                                  textAlign: 'center',
                                  color: '#64748b',
                                }}
                              >
                                এখনো কোনো সিট বা মালামাল বুকিং হয়নি।
                              </td>
                            </tr>
                          ) : (
                            counterSummaryList.map((row, rIdx) => (
                              <tr
                                key={row.counterId}
                                style={{
                                  backgroundColor: rIdx % 2 === 0 ? '#ffffff' : '#f8fafc',
                                }}
                              >
                                <td style={{ border: '1px solid #cbd5e1', padding: '4px', fontWeight: 700 }}>
                                  <span
                                    style={{
                                      display: 'inline-block',
                                      width: '7px',
                                      height: '7px',
                                      borderRadius: '999px',
                                      backgroundColor: row.color,
                                      marginRight: '4px',
                                    }}
                                  />
                                  {row.counterName}
                                </td>
                                <td
                                  style={{
                                    border: '1px solid #cbd5e1',
                                    padding: '4px',
                                    fontFamily: 'monospace',
                                    fontWeight: 700,
                                  }}
                                >
                                  {row.seats.length > 0 ? row.seats.join(', ') : 'মালামাল'}
                                </td>
                                <td
                                  style={{
                                    border: '1px solid #cbd5e1',
                                    padding: '4px',
                                    textAlign: 'center',
                                    fontWeight: 800,
                                  }}
                                >
                                  {toBengaliDigits(row.seats.length)}
                                </td>
                                <td
                                  style={{
                                    border: '1px solid #cbd5e1',
                                    padding: '4px',
                                    textAlign: 'right',
                                  }}
                                >
                                  {formatTaka(row.cargoFare)}
                                </td>
                                <td
                                  style={{
                                    border: '1px solid #cbd5e1',
                                    padding: '4px',
                                    textAlign: 'right',
                                    fontWeight: 800,
                                    color: '#1e3a8a',
                                  }}
                                >
                                  {formatTaka(row.totalFare)}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                        <tfoot>
                          <tr style={{ backgroundColor: '#e2e8f0', fontWeight: 800, color: '#0f172a' }}>
                            <td
                              colSpan={2}
                              style={{ border: '1px solid #cbd5e1', padding: '4px', textAlign: 'right' }}
                            >
                              সর্বমোট কাউন্টার হিসাব:
                            </td>
                            <td style={{ border: '1px solid #cbd5e1', padding: '4px', textAlign: 'center' }}>
                              {toBengaliDigits(manifestSeatCount)}
                            </td>
                            <td style={{ border: '1px solid #cbd5e1', padding: '4px', textAlign: 'right' }}>
                              {formatTaka(grandCargoFare)}
                            </td>
                            <td style={{ border: '1px solid #cbd5e1', padding: '4px', textAlign: 'right', color: '#15803d' }}>
                              {formatTaka(grandNetTotal)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>

                  {/* Detailed Ticket / Passenger Manifest Table */}
                  {printableManifestBookings.length > 0 && (
                    <div style={{ marginTop: '8px' }}>
                      <div
                        style={{
                          backgroundColor: '#0f172a',
                          color: '#ffffff',
                          padding: '4px 8px',
                          fontSize: '11px',
                          fontWeight: 800,
                          borderRadius: '4px 4px 0 0',
                        }}
                      >
                        {isBookingPointUser
                          ? 'নিজস্ব কাউন্টারের যাত্রী ও টিকিট তালিকা'
                          : 'বিস্তারিত যাত্রী ও টিকিট তালিকা'}{' '}
                        ({toBengaliDigits(printableManifestBookings.length)} টি টিকিট)
                      </div>
                      <table
                        style={{
                          width: '100%',
                          borderCollapse: 'collapse',
                          border: '1px solid #cbd5e1',
                          fontSize: '9.5px',
                        }}
                      >
                        <thead>
                          <tr style={{ backgroundColor: '#f1f5f9', color: '#0f172a', fontWeight: 800 }}>
                            <th style={{ border: '1px solid #cbd5e1', padding: '4px', textAlign: 'center' }}>ক্র.</th>
                            <th style={{ border: '1px solid #cbd5e1', padding: '4px', textAlign: 'left' }}>টিকিট নং</th>
                            <th style={{ border: '1px solid #cbd5e1', padding: '4px', textAlign: 'left' }}>কাউন্টার</th>
                            <th style={{ border: '1px solid #cbd5e1', padding: '4px', textAlign: 'left' }}>যাত্রী ও মোবাইল</th>
                            <th style={{ border: '1px solid #cbd5e1', padding: '4px', textAlign: 'left' }}>বোর্ডিং → গন্তব্য</th>
                            <th style={{ border: '1px solid #cbd5e1', padding: '4px', textAlign: 'center' }}>সিট নং</th>
                            <th style={{ border: '1px solid #cbd5e1', padding: '4px', textAlign: 'right' }}>নিট টাকা</th>
                          </tr>
                        </thead>
                        <tbody>
                          {printableManifestBookings.map((b, bIdx) => {
                            const fareParts = getBookingFareParts(b);
                            const matchedCounter = counters.find((c) => c.id === b.counterId);
                            const printableCounterName = getPrintableCounterLabel(
                              matchedCounter?.name || b.counterName || 'কাউন্টার'
                            );
                            return (
                              <tr
                                key={b.id}
                                style={{
                                  backgroundColor: bIdx % 2 === 0 ? '#ffffff' : '#f8fafc',
                                }}
                              >
                                <td style={{ border: '1px solid #cbd5e1', padding: '3px 4px', textAlign: 'center' }}>
                                  {toBengaliDigits(bIdx + 1)}
                                </td>
                                <td style={{ border: '1px solid #cbd5e1', padding: '3px 4px', fontFamily: 'monospace', fontWeight: 700 }}>
                                  {b.ticketNo}
                                </td>
                                <td style={{ border: '1px solid #cbd5e1', padding: '3px 4px', fontWeight: 700 }}>
                                  {printableCounterName}
                                </td>
                                <td style={{ border: '1px solid #cbd5e1', padding: '3px 4px' }}>
                                  {b.passengerName || '—'}
                                  {b.passengerPhone ? ` (${b.passengerPhone})` : ''}
                                </td>
                                <td style={{ border: '1px solid #cbd5e1', padding: '3px 4px' }}>
                                  {b.boardingPoint || 'কাউন্টার'} →{' '}
                                  {b.destination || (currentSchedule.direction === 'UP' ? 'ঢাকা' : 'মাদারীপুর')}
                                </td>
                                <td style={{ border: '1px solid #cbd5e1', padding: '3px 4px', textAlign: 'center', fontFamily: 'monospace', fontWeight: 800 }}>
                                  {b.seatNumbers.length > 0 ? b.seatNumbers.join(', ') : 'মালামাল'}
                                </td>
                                <td style={{ border: '1px solid #cbd5e1', padding: '3px 4px', textAlign: 'right', fontWeight: 800 }}>
                                  {formatTaka(fareParts.totalFare)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot>
                          <tr style={{ backgroundColor: '#eff6ff', fontWeight: 800, color: '#1e3a8a' }}>
                            <td colSpan={5} style={{ border: '1px solid #cbd5e1', padding: '4px', textAlign: 'right' }}>
                              মোট হিসাব (সিট {formatTaka(grandSeatFare)} + মাল {formatTaka(grandCargoFare)}
                              {grandGrossTotal > grandNetTotal ? ` · যাত্রী আদায় ${formatTaka(grandGrossTotal)}` : ''}
                              ):
                            </td>
                            <td style={{ border: '1px solid #cbd5e1', padding: '4px', textAlign: 'center' }}>
                              {toBengaliDigits(manifestSeatCount)} সিট
                            </td>
                            <td style={{ border: '1px solid #cbd5e1', padding: '4px', textAlign: 'right', color: '#15803d' }}>
                              {formatTaka(grandNetTotal)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  )}

                  {/* Signature Footer */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                      gap: '24px',
                      paddingTop: '28px',
                      textAlign: 'center',
                      fontSize: '10.5px',
                      fontWeight: 700,
                      color: '#334155',
                    }}
                  >
                    <div style={{ borderTop: '1px solid #94a3b8', paddingTop: '4px' }}>
                      কাউন্টার মাস্টার স্বাক্ষর
                    </div>
                    <div style={{ borderTop: '1px solid #94a3b8', paddingTop: '4px' }}>
                      সুপারভাইজার স্বাক্ষর
                    </div>
                    <div style={{ borderTop: '1px solid #94a3b8', paddingTop: '4px' }}>
                      ড্রাইভার স্বাক্ষর
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* Thermal Ticket Print Modal */}
      {printedBooking && (
        <ThermalTicketModal
          booking={printedBooking}
          onClose={() => setPrintedBooking(null)}
          onPrinted={() => {
            if (currentSchedule) fetchScheduleDetails(currentSchedule.id);
          }}
        />
      )}

      {/* Counter Departure Now Time Modal (from Supervisor/Road Counter Tree) */}
      {nowModalCounter && currentSchedule && (
        <CounterDepartureNowModal
          isOpen={Boolean(nowModalCounter)}
          schedule={currentSchedule}
          counter={nowModalCounter}
          existingLog={departureLogs.find(
            (l) => l.scheduleId === currentSchedule.id && l.counterId === nowModalCounter.id
          )}
          bookingStat={
            computeCounterBookingTimingStats(
              currentSchedule,
              [nowModalCounter],
              bookedSeats,
              departureLogs
            )[nowModalCounter.id]
          }
          canRecord={
            isMasterAdmin ||
            isCoordinator ||
            isSupervisor ||
            (user?.role === 'booking_point' && user?.counterId === nowModalCounter.id)
          }
          canDelete={isMasterAdmin || isCoordinator}
          onClose={() => setNowModalCounter(null)}
          onSaved={(savedLog) => {
            setDepartureLogs((prev) => {
              const filtered = prev.filter((l) => l.id !== savedLog.id);
              return [...filtered, savedLog];
            });
            setSuccessMsg(
              `${savedLog.counterName} — গাড়ি ছাড়ার সময় ${savedLog.actualDepartureTime} সেভ হয়েছে!`
            );
          }}
          onDeleted={(logId) => {
            setDepartureLogs((prev) => prev.filter((l) => l.id !== logId));
            setSuccessMsg('কাউন্টার ছাড়ার লগ মুছে ফেলা হয়েছে।');
          }}
        />
      )}
    </div>
  );
};
