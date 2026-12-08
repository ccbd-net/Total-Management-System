import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
import { useRealtime } from '../context/RealtimeContext.tsx';
import { api } from '../services/api.ts';
import type { Schedule, Booking, Counter, CounterDepartureLog } from '../types/index.ts';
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
import { getEffectiveSeatCapacity } from '../utils/seatPlan.ts';
import {
  formatCounterSerial,
  getCounterSerialNumber,
  sortCountersBySerial,
} from '../utils/counterSort.ts';
import {
  Armchair,
  Calendar,
  User,
  Phone,
  MapPin,
  CheckCircle,
  AlertTriangle,
  Printer,
  RefreshCw,
  Check,
  FileSpreadsheet,
  Pencil,
  X,
  Navigation,
  Lock,
  Clock,
  ChevronDown,
  ChevronUp,
  Timer,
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
  const [nowModalCounter, setNowModalCounter] = useState<Counter | null>(null);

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

  // Load active counters
  const fetchCounters = async () => {
    try {
      const res = await api.getCounters();
      setCounters(res.counters);
    } catch (err) {
      console.error('Failed to load counters:', err);
    }
  };

  const roadCounterIds = new Set(
    counters.filter((c) => c.status === 'active' && c.counterType === 'road_booking').map((c) => c.id)
  );
  const directionCounters = sortCountersBySerial(
    counters.filter(
      (c) =>
        c.status === 'active' &&
        c.tripDirection === direction &&
        (!isRoadMode || c.counterType === 'road_booking')
    )
  );

  useEffect(() => {
    if (directionCounters.length > 0) {
      if (isRoadMode) {
        const fixedRoad =
          directionCounters.find((c) => c.isSystemFixed) || directionCounters[0];
        if (selectedCounterId !== fixedRoad.id) {
          setSelectedCounterId(fixedRoad.id);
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
  }, [direction, counters, user?.counterId, isRoadMode, selectedCounterId]);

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
    <div className="space-y-3">
      {/* Top Controls: Date, Direction & Schedule Selector */}
      <div className="vms-bevel-card rounded-xl overflow-hidden">
        <div className="vms-bevel-header px-3 py-2 flex flex-col md:flex-row md:items-center justify-between gap-2">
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
                    ? 'রোড বুকিং — আপ ট্রিপ (সুপারভাইজার ও পথিমধ্যে যাত্রী)'
                    : 'রোড বুকিং — ডাউন ট্রিপ (সুপারভাইজার ও পথিমধ্যে যাত্রী)'
                  : direction === 'UP'
                  ? 'আপ ট্রিপ সিট বুকিং ও টিকিটিং শীট (মাদারীপুর ➜ ঢাকা)'
                  : 'ডাউন ট্রিপ সিট বুকিং ও টিকিটিং শীট (ঢাকা ➜ মাদারীপুর)'}
              </h2>
              <p className="hidden sm:block text-[10px] text-slate-600 dark:text-[#93c5fd] leading-tight">
                {isRoadMode
                  ? 'রোড বুকিং কাউন্টার লক করা — পথিমধ্যে যাত্রী ও মালের ভাড়া সরাসরি ওয়েবিলের "রোড" খাতে যোগ হবে'
                  : direction === 'UP'
                  ? 'শুধুমাত্র আপ ট্রিপ ও আপ কাউন্টার ভিত্তিক আসন বুকিং ও তাৎক্ষণিক প্রিন্ট'
                  : 'শুধুমাত্র ডাউন ট্রিপ ও ডাউন কাউন্টার ভিত্তিক আসন বুকিং ও তাৎক্ষণিক প্রিন্ট'}
              </p>
            </div>
          </div>

          {/* Up / Down Tabs (only shown when not controlled by Sidebar tree) & Date */}
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {!forcedDirection && (
              <div className="flex vms-tab-group p-0.5 rounded-lg text-[11px] font-bold gap-0.5">
                <button
                  type="button"
                  onClick={() => setDirection('UP')}
                  className={`px-2.5 py-1 rounded-md transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    direction === 'UP' ? 'vms-tab-selected' : 'vms-tab-idle'
                  }`}
                >
                  আপ (মাদারীপুর ➜ ঢাকা)
                </button>
                <button
                  type="button"
                  onClick={() => setDirection('DOWN')}
                  className={`px-2.5 py-1 rounded-md transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    direction === 'DOWN' ? 'vms-tab-selected' : 'vms-tab-idle'
                  }`}
                >
                  ডাউন (ঢাকা ➜ মাদারীপুর)
                </button>
              </div>
            )}
            {forcedDirection && (
              <span className="px-2.5 py-1 rounded-lg vms-bevel-btn text-[11px] font-extrabold text-[#1e3a8a] dark:text-[#38bdf8] whitespace-nowrap">
                {direction === 'UP' ? 'আপ ট্রিপ' : 'ডাউন ট্রিপ'}
              </span>
            )}

            {/* Date Selector */}
            <div className="flex items-center gap-1 vms-bevel-btn px-2 py-1 rounded-lg text-[11px] font-bold text-slate-900 dark:text-white">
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
              className="p-1.5 vms-bevel-btn text-[#1d4ed8] dark:text-[#38bdf8] rounded-lg transition-all cursor-pointer"
              title="রিফ্রেশ"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Schedule List: UP grouped by Route, DOWN strictly chronological without route grouping */}
        <div className="p-2.5 sm:p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#1d4ed8]" />
              <span>
                নির্ধারিত ট্রিপ তালিকা ({formatBengaliDate(date)} ·{' '}
                {toBengaliDigits(countTransportTrips(schedules).trips)} ট্রিপ /{' '}
                {toBengaliDigits(schedules.length)} সিঙ্গেল)
              </span>
            </div>
            <span className="text-[10px] text-slate-500">
              {direction === 'DOWN'
                ? 'ছাড়ার সময় অনুযায়ী ১, ২, ৩ ক্রমিক (আসন্ন ৩ ট্রিপ হাইলাইট) · বুকিং করতে সারিতে ক্লিক করুন'
                : 'রুট নং ও ছাড়ার সময় অনুযায়ী সাজানো · বুকিং করতে সারিতে ক্লিক করুন'}
            </span>
          </div>

          {schedules.length === 0 ? (
            <div className="p-4 bg-[#f8fafc] rounded-xl text-center text-xs text-slate-600 border border-slate-200">
              নির্বাচিত তারিখ ({formatBengaliDate(date)}) এ কোনো বুকিংযোগ্য{' '}
              {direction === 'UP' ? 'আপ ট্রিপ' : 'ডাউন ট্রিপ'} পাওয়া যায়নি (সমন্বয়কৃত গাড়িগুলো এখান থেকে বাদ দেওয়া হয়েছে)।
            </div>
          ) : direction === 'DOWN' ? (
            <div className="vms-seatplan-route-card rounded-xl overflow-hidden">
              <div className="vms-seatplan-route-header text-xs">
                <div className="flex items-center gap-2 font-extrabold min-w-0 text-slate-900 dark:text-white">
                  <span className="truncate">ডাউন ট্রিপ সময়ানুক্রমিক সিরিয়াল তালিকা</span>
                </div>
                <span className="px-2 py-0.5 rounded-md bg-white/95 dark:bg-[#0f1d36] text-[#1e3a8a] dark:text-white border border-[#b6c5d8] dark:border-[#4163a1] text-[10px] font-extrabold tabular-nums shrink-0 whitespace-nowrap">
                  মোট {toBengaliDigits(countTransportTrips(schedules).trips)} ট্রিপ ({toBengaliDigits(schedules.length)} সিঙ্গেল)
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[11px]">
                  <thead>
                    <tr className="font-bold text-[11px]">
                      <th className="py-2 px-2.5 text-center w-12">ক্রম</th>
                      <th className="py-2 px-2.5 whitespace-nowrap">তারিখ</th>
                      <th className="py-2 px-2.5 whitespace-nowrap">রুট</th>
                      <th className="py-2 px-2.5 whitespace-nowrap">ট্রিপ নং</th>
                      <th className="py-2 px-2.5 whitespace-nowrap">ছাড়ার সময়</th>
                      <th className="py-2 px-2.5 whitespace-nowrap">গাড়ি নম্বর</th>
                      <th className="py-2 px-2.5 whitespace-nowrap">সুপারভাইজার</th>
                      <th className="py-2 px-2.5 text-center whitespace-nowrap">খালি আসন</th>
                      <th className="py-2 px-2.5 text-center whitespace-nowrap">বুকিং সিলেক্ট</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#b6c5d8] dark:divide-[#4163a1]">
                    {schedules.map((sch, idx) => {
                      const isSelected = sch.id === selectedScheduleId;
                      const bookedCount = sch.totalBookedSeats || 0;
                      const effectiveCapacity = getEffectiveSeatCapacity(
                        sch.seatCapacity,
                        sch.hasEngineCoverSeats
                      );
                      const availableCount = effectiveCapacity - bookedCount;
                      const proximityRank = downProximityMap.get(sch.id);
                      const proximityStyle = proximityRank
                        ? getProximityMarkingStyle(proximityRank as 1 | 2 | 3)
                        : null;
                      const rowClass = isSelected
                        ? 'font-bold ring-2 ring-inset ring-[#00d95f] dark:ring-[#00e5ff]'
                        : '';

                      return (
                        <tr
                          key={sch.id}
                          onClick={() => setSelectedScheduleId(sch.id)}
                          className={`cursor-pointer transition-colors ${rowClass}`}
                        >
                          <td className="py-2 px-2.5 text-center font-bold tabular-nums">
                            {toBengaliDigits(idx + 1)}
                          </td>
                          <td className="py-2 px-2.5 whitespace-nowrap tabular-nums">
                            {formatBengaliDate(sch.date)}
                          </td>
                          <td className="py-2 px-2.5 font-semibold whitespace-nowrap">
                            <span className="inline-block px-2 py-0.5 rounded-md vms-seatplan-block text-slate-900 dark:text-slate-100 border border-[#b6c5d8] dark:border-[#496dad] font-bold text-[10.5px]">
                              {formatCompactRouteDisplay(sch.routeNumber, sch.routeName)}
                            </span>
                          </td>
                          <td className="py-2 px-2.5 font-mono font-bold whitespace-nowrap">
                            <span>{sch.tripNo}</span>
                            {sch.tripSequenceLabel && (
                              <span className="ml-1.5 text-[10px] font-sans font-bold">
                                ({sch.tripSequenceLabel})
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-2.5 font-mono font-bold whitespace-nowrap tabular-nums">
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
                          <td className="py-2 px-2.5 font-bold whitespace-nowrap tabular-nums">
                            {sch.vehicleRegNo}
                          </td>
                          <td className="py-2 px-2.5 whitespace-nowrap">
                            {sch.supervisor || 'অনির্ধারিত'}
                          </td>
                          <td className="py-2 px-2.5 text-center whitespace-nowrap tabular-nums">
                            <span className="font-bold">{toBengaliDigits(availableCount)}</span>
                            <span className="opacity-70">/{toBengaliDigits(effectiveCapacity)}</span>
                          </td>
                          <td className="py-2 px-2.5 text-center whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedScheduleId(sch.id);
                              }}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                isSelected
                                  ? 'vms-seatplan-btn ring-1 ring-[#00d95f] dark:ring-[#00e5ff]'
                                  : 'bg-[#f8fafc] dark:bg-[#152647] hover:bg-[#eef2f7] dark:hover:bg-[#1f355c] text-slate-900 dark:text-slate-100 border border-[#b6c5d8] dark:border-[#4163a1]'
                              }`}
                            >
                              {isSelected ? 'নির্বাচিত' : 'নির্বাচন করুন'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {routeGroups.map((group) => {
                const groupTripStats = countTransportTrips(group.trips);
                return (
                  <div
                    key={`${direction}-${group.routeName}`}
                    className="vms-seatplan-route-card rounded-xl overflow-hidden"
                  >
                    {/* Slim 1-Line Seat-Plan Route Header */}
                    <div className="vms-seatplan-route-header text-xs">
                      <div className="flex items-center gap-1.5 font-bold min-w-0 flex-1">
                        <span className="px-2 py-0.5 rounded-md text-[10.5px] font-black tabular-nums vms-seatplan-block text-slate-900 dark:text-white border border-[#b6c5d8] dark:border-[#496dad] shrink-0 whitespace-nowrap">
                          {toBengaliDigits(group.routeNumber)} নং রুট
                        </span>
                        <span className="font-extrabold truncate text-slate-900 dark:text-white">
                          {stripRouteNumberPrefix(group.routeName)}
                        </span>
                      </div>
                      <span className="px-2 py-0.5 rounded-md bg-white/95 dark:bg-[#0f1d36] text-[#1e3a8a] dark:text-white border border-[#b6c5d8] dark:border-[#4163a1] text-[10px] font-extrabold tabular-nums shrink-0 whitespace-nowrap">
                        মোট {toBengaliDigits(groupTripStats.trips)} ট্রিপ ({toBengaliDigits(groupTripStats.singles)} সিঙ্গেল)
                      </span>
                    </div>

                    {/* Excel Grid Table (Seat-Plan Header & Inner Grid Lines) */}
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-left text-[11px]">
                        <thead>
                          <tr className="font-bold text-[11px]">
                            <th className="py-2 px-2.5 text-center w-12">ক্রম</th>
                            <th className="py-2 px-2.5 whitespace-nowrap">তারিখ</th>
                            <th className="py-2 px-2.5 whitespace-nowrap">ট্রিপ নং</th>
                            <th className="py-2 px-2.5 whitespace-nowrap">ছাড়ার সময়</th>
                            <th className="py-2 px-2.5 whitespace-nowrap">গাড়ি নম্বর</th>
                            <th className="py-2 px-2.5 whitespace-nowrap">সুপারভাইজার</th>
                            <th className="py-2 px-2.5 text-center whitespace-nowrap">খালি আসন</th>
                            <th className="py-2 px-2.5 text-center whitespace-nowrap">বুকিং সিলেক্ট</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#b6c5d8] dark:divide-[#4163a1]">
                          {group.trips.map((sch) => {
                            const isSelected = sch.id === selectedScheduleId;
                            const bookedCount = sch.totalBookedSeats || 0;
                            const effectiveCapacity = getEffectiveSeatCapacity(
                              sch.seatCapacity,
                              sch.hasEngineCoverSeats
                            );
                            const availableCount = effectiveCapacity - bookedCount;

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
                                <td className="py-2 px-2.5 text-center font-bold tabular-nums">
                                  {toBengaliDigits(sch.serialInRoute)}
                                </td>
                                <td className="py-2 px-2.5 whitespace-nowrap tabular-nums">
                                  {formatBengaliDate(sch.date)}
                                </td>
                                <td className="py-2 px-2.5 font-mono font-bold whitespace-nowrap">
                                  <span>{sch.tripNo}</span>
                                  {sch.tripSequenceLabel && (
                                    <span className="ml-1.5 text-[10px] font-sans font-bold">
                                      ({sch.tripSequenceLabel})
                                    </span>
                                  )}
                                  {sch.isNightHold && (
                                    <span className="ml-1.5 text-[10px] font-sans font-bold">
                                      · নাইট হোল্ড
                                    </span>
                                  )}
                                </td>
                                <td className="py-2 px-2.5 font-mono font-bold whitespace-nowrap tabular-nums">
                                  {formatTime12Hour(sch.departureTime)}
                                </td>
                                <td className="py-2 px-2.5 font-bold whitespace-nowrap tabular-nums">
                                  {sch.vehicleRegNo}
                                </td>
                                <td className="py-2 px-2.5 whitespace-nowrap">
                                  {sch.supervisor || 'অনির্ধারিত'}
                                </td>
                                <td className="py-2 px-2.5 text-center whitespace-nowrap tabular-nums">
                                  <span className="font-bold">
                                    {toBengaliDigits(availableCount)}
                                  </span>
                                  <span className="opacity-70">
                                    /{toBengaliDigits(effectiveCapacity)}
                                  </span>
                                </td>
                                <td className="py-2 px-2.5 text-center whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedScheduleId(sch.id);
                                    }}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                      isSelected
                                        ? 'vms-seatplan-btn ring-1 ring-[#00d95f] dark:ring-[#00e5ff]'
                                        : 'bg-[#f8fafc] dark:bg-[#152647] hover:bg-[#eef2f7] dark:hover:bg-[#1f355c] text-slate-900 dark:text-slate-100 border border-[#b6c5d8] dark:border-[#4163a1]'
                                    }`}
                                  >
                                    {isSelected ? 'নির্বাচিত' : 'নির্বাচন করুন'}
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Main Layout: Left Bus Seat Map, Right Booking Form */}
      {currentSchedule && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
            {/* Left Column: Interactive Seat Plan */}
            <div className="md:col-span-6 xl:col-span-5 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-2xs flex flex-col items-center">
              {/* Alert Banner if Trip Info Changed */}
              <div className="w-full">
                <TripAlertBanner schedule={currentSchedule} />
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
                    className="w-full mb-3 px-3 py-2.5 bg-[#f8fafc] rounded-xl border border-[#bfdbfe] space-y-1.5"
                  >
                    {/* Line 1: চেকিং ইনফো* আপ/ডাউন রুট (চেকিং টাইম) এখন */}
                    <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-extrabold text-[#1e3a8a] border-b border-[#dbeafe] pb-1">
                      <div className="flex flex-wrap items-center gap-1 min-w-0">
                        <span className="text-[#dc2626]">চেকিং ইনফো*</span>
                        <span>{currentSchedule.direction === 'UP' ? 'আপ' : 'ডাউন'}</span>
                        <span className="truncate">
                          {formatCompactRouteDisplay(currentSchedule.routeNumber, currentSchedule.routeName)}
                        </span>
                        <span className="text-[#1d4ed8] font-mono tabular-nums">({checkingTimeText})</span>
                      </div>
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#eff6ff] border border-[#bfdbfe] text-[10px] font-black text-[#1d4ed8] shrink-0">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#16a34a]" />
                        <span>এখন {liveDhakaTime}</span>
                      </span>
                    </div>

                    {/* Line 2: তারিখ - গাড়ি নং - ছাড়ার সময় - সুভা নাম */}
                    <div className="text-[11px] font-bold text-slate-800 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 tabular-nums">
                      <span>{formatBengaliDate(currentSchedule.date)}</span>
                      <span className="text-slate-400">-</span>
                      <span className="font-mono font-black text-slate-950">{currentSchedule.vehicleRegNo}</span>
                      <span className="text-slate-400">-</span>
                      <span className="font-mono text-[#1e3a8a]">{formatTime12Hour(currentSchedule.departureTime)}</span>
                      <span className="text-slate-400">-</span>
                      <span>সুভা {currentSchedule.supervisor || 'অনির্ধারিত'}</span>
                    </div>

                    {/* Line 3: সিট সংখ্যা - কাউবুক + রোডবুক = মোট বুক (+ সাবমিট) */}
                    <div className="pt-0.5 flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-extrabold text-[#1e3a8a] tabular-nums">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-900">
                          সিট {toBengaliDigits(effectiveTotalSeats)}
                        </span>
                        <span className="text-slate-400">-</span>
                        <label className="inline-flex items-center gap-1 text-slate-700">
                          <span>কাউবুক</span>
                          {canEditCheckerCounts ? (
                            <input
                              type="number"
                              min="0"
                              max="200"
                              value={checkerCounterInput}
                              onChange={(e) => setCheckerCounterInput(e.target.value)}
                              placeholder="০"
                              className="w-12 px-1.5 py-0.5 bg-white border border-slate-300 rounded text-center text-xs font-black text-slate-950 outline-none focus:ring-2 focus:ring-[#1d4ed8] tabular-nums"
                            />
                          ) : (
                            <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-950">
                              {toBengaliDigits(counterVal)}
                            </span>
                          )}
                        </label>
                        <span>+</span>
                        <label className="inline-flex items-center gap-1 text-slate-700">
                          <span>রোডবুক</span>
                          {canEditCheckerCounts ? (
                            <input
                              type="number"
                              min="0"
                              max="200"
                              value={checkerRoadInput}
                              onChange={(e) => setCheckerRoadInput(e.target.value)}
                              placeholder="০"
                              className="w-12 px-1.5 py-0.5 bg-white border border-slate-300 rounded text-center text-xs font-black text-slate-950 outline-none focus:ring-2 focus:ring-[#1d4ed8] tabular-nums"
                            />
                          ) : (
                            <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-950">
                              {toBengaliDigits(roadVal)}
                            </span>
                          )}
                        </label>
                        <span>=</span>
                        <span
                          className={`px-1.5 py-0.5 rounded border font-black ${
                            remainingSeats < 0
                              ? 'bg-red-50 border-red-200 text-red-700'
                              : 'bg-[#eff6ff] border-[#bfdbfe] text-[#1d4ed8]'
                          }`}
                        >
                          মোট বুক {toBengaliDigits(totalChecked)}
                        </span>
                      </div>

                      {canEditCheckerCounts && (
                        <button
                          type="submit"
                          disabled={checkerSaving}
                          className="px-2.5 py-1 vms-seatplan-btn rounded-md text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                        >
                          {checkerSaving ? 'জমা...' : 'সাবমিট'}
                        </button>
                      )}
                    </div>

                    {checkerErrorMsg && (
                      <div className="text-[10.5px] font-bold text-red-700 bg-red-50 border border-red-200 rounded px-2 py-1">
                        {checkerErrorMsg}
                      </div>
                    )}
                    {checkerSuccessMsg && (
                      <div className="text-[10.5px] font-bold text-[#1e3a8a] bg-[#eff6ff] border border-[#bfdbfe] rounded px-2 py-1">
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
                currentCounterColor={currentCounterColor}
                onSeatToggle={handleSeatToggle}
                counters={counters}
                readOnly={isReadOnlyViewer}
              />

              {/* Rule 1.1: Counter List Tree for Now Time Departure Logging (Never changes seat booking selectedCounterId) */}
              {(isRoadMode || isSupervisor || isCoordinator || isMasterAdmin || user?.role === 'booking_point') && (() => {
                const tripDirectionCounters = sortCountersBySerial(
                  counters.filter(
                    (c) => c.status === 'active' && c.tripDirection === currentSchedule.direction
                  )
                );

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
              className={`md:col-span-6 xl:col-span-7 bg-white p-5 rounded-2xl border shadow-2xs ${
                editingBooking
                  ? 'border-amber-400 ring-2 ring-amber-400/30'
                  : 'border-slate-200'
              }`}
            >
              {editingBooking && (
                <div className="mb-3 px-3.5 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-700 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-amber-900 dark:text-amber-200">
                    <Pencil className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>
                      এডিট মোড চালু — টিকিট নং <span className="font-mono">{editingBooking.ticketNo}</span>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCancelEditBooking}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#0b162c] border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                    <span>এডিট বাতিল</span>
                  </button>
                </div>
              )}

              <div className="flex items-center justify-between mb-4 pb-2 border-b border-slate-200 gap-2">
                <div>
                  <h3 className="font-bold text-base text-slate-900">
                    {editingBooking ? 'বুকিং সংশোধন (সিট, যাত্রী ও ভাড়া)' : 'যাত্রী তথ্য ও বুকিং কনফার্মেশন'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {editingBooking
                      ? 'সিট যোগ/বিয়োগ, ভাড়া বা যাত্রীর তথ্য পরিবর্তন করে আপডেট করুন'
                      : 'আসন ও মালের ভাড়া এন্ট্রি করে বুকিং সম্পন্ন করুন'}
                  </p>
                </div>

                {/* Counter Selector - Strictly Locked in Road Mode; Scoped by Direction Otherwise */}
                <div className="text-right">
                  <label className="text-[11px] font-semibold text-slate-500 block mb-1">
                    {isRoadMode
                      ? direction === 'UP'
                        ? 'আপ রোড বুকিং কাউন্টার (লকড)'
                        : 'ডাউন রোড বুকিং কাউন্টার (লকড)'
                      : direction === 'UP'
                      ? 'আপ বুকিং কাউন্টার'
                      : 'ডাউন বুকিং কাউন্টার'}
                  </label>
                  {isRoadMode ? (
                    directionCounters.length > 0 ? (
                      <div
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#eff6ff] dark:bg-[#102447] border border-[#bfdbfe] dark:border-[#2c528f] rounded-xl text-xs font-extrabold text-[#1e3a8a] dark:text-[#ccf8ff]"
                        title="রোড বুকিং মোডে কাউন্টার পরিবর্তন করা যাবে না"
                      >
                        <Lock className="w-3 h-3 text-[#1d4ed8] dark:text-[#22ff66] shrink-0" />
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: currentCounterColor }}
                        />
                        <span>
                          {activeCounter?.name || (direction === 'UP' ? 'রোড (আপ)' : 'রোড (ডাউন)')}
                        </span>
                      </div>
                    ) : (
                      <span className="inline-block text-[11px] font-bold text-red-600 bg-red-50 border border-red-200 px-2.5 py-1 rounded-lg">
                        কোনো সক্রিয় {direction === 'UP' ? 'আপ' : 'ডাউন'} রোড বুকিং কাউন্টার নেই
                      </span>
                    )
                  ) : isMasterAdmin || isModerator || isCoordinator ? (
                    directionCounters.length > 0 ? (
                      <select
                        value={selectedCounterId}
                        onChange={(e) => setSelectedCounterId(e.target.value)}
                        className="text-xs font-bold p-1.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-slate-900 outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                      >
                        {directionCounters.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.code})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="inline-block text-[11px] font-bold text-red-600 bg-red-50 border border-red-200 px-2.5 py-1 rounded-lg">
                        কোনো সক্রিয় {direction === 'UP' ? 'আপ' : 'ডাউন'} কাউন্টার নেই
                      </span>
                    )
                  ) : (
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-bold text-slate-900">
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
                <div className="mb-4 p-3 bg-[#eff6ff] text-[#1e3a8a] text-xs font-bold rounded-xl border border-[#1d4ed8] flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-[#1d4ed8]" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {successMsg && (
                <div className="mb-4 p-3 bg-[#eff6ff] text-[#1e3a8a] text-xs font-semibold rounded-xl border border-[#bfdbfe] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle className="w-4 h-4 shrink-0 text-[#1d4ed8]" />
                    <span>{successMsg}</span>
                  </div>
                  {(lastUpdatedBooking || printedBooking) && (
                    <button
                      type="button"
                      onClick={() => setPrintedBooking(lastUpdatedBooking || printedBooking)}
                      className="px-2.5 py-1 vms-seatplan-btn rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>প্রিন্ট ভিউ</span>
                    </button>
                  )}
                </div>
              )}

              <form onSubmit={handleConfirmBooking} className="space-y-4">
                {/* Selected Seats Banner & Seat + Cargo Fare Inputs */}
                <div className="p-4 bg-[#f8fafc] rounded-2xl border border-slate-200 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-3">
                    <div>
                      <span className="text-xs text-slate-600 font-semibold">নির্বাচিত আসন সমূহ:</span>
                      <div className="text-base font-black text-slate-900 mt-0.5">
                        {selectedSeats.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5 items-center">
                            {selectedSeats.map((s) => (
                              <span
                                key={s}
                                className="px-2.5 py-0.5 rounded-lg text-white text-xs font-bold shadow-xs"
                                style={{ backgroundColor: currentCounterColor }}
                              >
                                {s}
                              </span>
                            ))}
                            <span className="text-xs text-slate-600 font-bold ml-1">
                              (মোট {toBengaliDigits(selectedSeats.length)} টি আসন)
                            </span>
                          </div>
                        ) : parsedCargoFare > 0 ? (
                          <span className="text-[#1d4ed8] text-xs font-bold">
                            মালামাল বুকিং (আসনবিহীন · শুধুমাত্র মালের ভাড়া)
                          </span>
                        ) : (
                          <span className="text-slate-500 text-xs font-normal">
                            বামপাশের বাস ম্যাপ থেকে আসন ক্লিক করুন অথবা মালের ভাড়া লিখুন
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-left sm:text-right shrink-0">
                      <span className="text-[11px] text-slate-600 font-semibold block">
                        সিট ({formatTaka(grossSeatFare)}) + মাল ({formatTaka(parsedCargoFare)})
                      </span>
                      <div className="text-xl font-black text-[#1d4ed8] tabular-nums">
                        যাত্রী: {formatTaka(passengerTotalFare)}
                      </div>
                      {commissionAmount > 0 && (
                        <div className="text-[11px] font-bold text-[#16a34a] tabular-nums">
                          কমিশন বাদে নিট জমা: {formatTaka(currentTotalFare)}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Auto-Multiplied & Editable Seat Fare + Manual Cargo Fare Side by Side */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Seat Fare Box */}
                    <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs space-y-2">
                      <div className="flex items-center justify-between gap-1">
                        <label className="text-xs font-black text-[#1e3a8a] flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-[#1d4ed8]" />
                          <span>সিট ভাড়া (৳) {selectedSeats.length > 0 ? '*' : ''}</span>
                        </label>
                        {isManualFareOverridden && perSeatRate > 0 && selectedSeats.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              setIsManualFareOverridden(false);
                              setManualFare(String(perSeatRate * selectedSeats.length));
                            }}
                            className="text-[10px] font-bold text-[#1d4ed8] hover:text-[#1e3a8a] bg-[#eff6ff] border border-[#bfdbfe] px-2 py-0.5 rounded cursor-pointer"
                          >
                            কাউন্টার ফিক্সড ভাড়া
                          </button>
                        ) : perSeatRate > 0 ? (
                          <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 px-1.5 py-0.5 rounded tabular-nums">
                            ফিক্সড: {formatTaka(perSeatRate)}/সিট
                          </span>
                        ) : null}
                      </div>

                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#1d4ed8] font-bold text-sm">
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
                          className="w-full pl-8 pr-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-sm font-bold text-slate-900 placeholder:text-slate-400 placeholder:font-semibold focus:ring-2 focus:ring-[#1d4ed8] focus:bg-white outline-none disabled:opacity-60 disabled:cursor-not-allowed tabular-nums"
                        />
                      </div>

                      {selectedSeats.length > 0 ? (
                        <div className="space-y-1 pt-0.5">
                          {perSeatRate > 0 && (
                            <div className="text-[11px] font-bold text-[#1e3a8a] bg-[#eff6ff] border border-[#bfdbfe] rounded-lg px-2.5 py-1 tabular-nums">
                              কাউন্টার ফিক্সড: {formatTaka(perSeatRate)} × {toBengaliDigits(selectedSeats.length)} সিট ={' '}
                              {formatTaka(multipliedRefFare)}
                            </div>
                          )}
                          {commissionPercent > 0 && (
                            <div className="text-[10.5px] font-bold text-slate-700 bg-[#f8fafc] border border-slate-200 rounded-lg px-2.5 py-1 tabular-nums">
                              যাত্রী পরিশোধ: <span className="text-slate-950">{formatTaka(passengerTotalFare)}</span> ·{' '}
                              কমিশন ({toBengaliDigits(commissionPercent)}%):{' '}
                              <span className="text-[#dc2626]">-{formatTaka(commissionAmount)}</span> ·{' '}
                              নিট জমা: <span className="text-[#16a34a]">{formatTaka(currentTotalFare)}</span>
                            </div>
                          )}
                        </div>
                      ) : (perSeatRate > 0 || commissionPercent > 0) ? (
                        <div className="text-[10.5px] font-bold text-slate-600 bg-[#f8fafc] border border-slate-200 rounded-lg px-2.5 py-1 tabular-nums">
                          {perSeatRate > 0 ? `স্থায়ী সিট ভাড়া: ${formatTaka(perSeatRate)}` : 'সিট ভাড়া: ম্যানুয়াল'}
                          {commissionPercent > 0 ? ` · কমিশন: ${toBengaliDigits(commissionPercent)}%` : ''}
                        </div>
                      ) : null}
                    </div>

                    {/* Cargo / Goods Fare Box */}
                    <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs space-y-2">
                      <div className="flex items-center justify-between gap-1">
                        <label className="text-xs font-black text-[#1e3a8a] flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-[#1e3a8a]" />
                          <span>মালের ভাড়া (ম্যানুয়াল ৳)</span>
                        </label>
                        <span className="text-[10px] font-bold text-[#1d4ed8] bg-[#eff6ff] px-1.5 py-0.5 rounded border border-[#bfdbfe]">
                          ঐচ্ছিক
                        </span>
                      </div>

                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#1e3a8a] font-bold text-sm">
                          ৳
                        </div>
                        <input
                          type="number"
                          min="0"
                          step="10"
                          value={cargoFare}
                          onChange={(e) => setCargoFare(e.target.value)}
                          placeholder="মালের ভাড়া লিখুন (যেমন: ২০০)"
                          className="w-full pl-8 pr-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-sm font-bold text-slate-900 placeholder-slate-400 focus:ring-2 focus:ring-[#1d4ed8] focus:bg-white outline-none tabular-nums"
                        />
                      </div>

                      <div className="text-[11px] text-slate-500">
                        সিট বুকিংয়ের সাথে বা শুধু মালের ভাড়া যোগ করা যাবে
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      যাত্রীর / প্রেরকের নাম
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#1d4ed8]">
                        <User className="w-4 h-4" />
                      </div>
                      <input
                        type="text"
                        value={passengerName}
                        onChange={(e) => setPassengerName(e.target.value)}
                        placeholder="যাত্রী বা মালামাল প্রেরকের নাম"
                        className="w-full pl-9 pr-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 focus:ring-2 focus:ring-[#1d4ed8] focus:bg-white outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      মোবাইল নম্বর
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#1d4ed8]">
                        <Phone className="w-4 h-4" />
                      </div>
                      <input
                        type="tel"
                        value={passengerPhone}
                        onChange={(e) => setPassengerPhone(e.target.value)}
                        placeholder="০১৭xxxxxxxx"
                        className="w-full pl-9 pr-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 focus:ring-2 focus:ring-[#1d4ed8] focus:bg-white outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      বোর্ডিং পয়েন্ট (উঠা)
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#1d4ed8]">
                        <MapPin className="w-4 h-4" />
                      </div>
                      <input
                        type="text"
                        value={boardingPoint}
                        onChange={(e) => setBoardingPoint(e.target.value)}
                        placeholder={activeCounter?.name || 'কাউন্টার পয়েন্ট'}
                        className="w-full pl-9 pr-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 focus:ring-2 focus:ring-[#1d4ed8] focus:bg-white outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      গন্তব্য (নামা)
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#1d4ed8]">
                        <MapPin className="w-4 h-4" />
                      </div>
                      <input
                        type="text"
                        value={destination}
                        onChange={(e) => setDestination(e.target.value)}
                        placeholder={currentSchedule.direction === 'UP' ? 'ঢাকা' : 'মাদারীপুর'}
                        className="w-full pl-9 pr-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 focus:ring-2 focus:ring-[#1d4ed8] focus:bg-white outline-none"
                      />
                    </div>
                  </div>
                  {!isRoadMode && (isMasterAdmin || isModerator) && directionCounters.length > 1 && (
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        বুকিং ইস্যুকারী কাউন্টার ({direction === 'UP' ? 'আপ কাউন্টারসমূহ' : 'ডাউন কাউন্টারসমূহ'})
                      </label>
                      <select
                        value={selectedCounterId}
                        onChange={(e) => setSelectedCounterId(e.target.value)}
                        className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:bg-white focus:ring-2 focus:ring-[#1d4ed8] outline-none"
                      >
                        {directionCounters.map((cnt) => (
                          <option key={cnt.id} value={cnt.id}>
                            {cnt.name} ({cnt.code})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {isReadOnlyViewer ? (
                  <div className="p-3 bg-[#eef2f7] dark:bg-[#152647] border border-[#b6c5d8] dark:border-[#4163a1] rounded-xl text-xs font-bold text-slate-900 dark:text-slate-100 text-center">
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
                        className="px-4 py-3 bg-slate-100 hover:bg-slate-200 dark:bg-[#0b162c] dark:hover:bg-[#132544] text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-[#1e3358] font-bold rounded-xl text-xs sm:text-sm cursor-pointer"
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
                      className={`flex-1 py-3 ${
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
            const totals = bookedSeats.reduce(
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
            return (
              <div className="vms-seatplan-route-card rounded-2xl overflow-hidden">
                <div className="vms-seatplan-route-header">
                  <div className="min-w-0">
                    <h3 className="font-extrabold text-xs sm:text-sm truncate text-slate-900 dark:text-white">
                      এই ট্রিপের বুকিং রেকর্ড ({toBengaliDigits(bookedSeats.length)} টি টিকিট/রসিদ)
                    </h3>
                    <p className="text-[10.5px] text-slate-600 dark:text-slate-300 mt-0.5 tabular-nums truncate">
                      মোট বিক্রিত আসন: <strong className="text-slate-900 dark:text-white">{toBengaliDigits(currentSchedule.totalBookedSeats || 0)} টি</strong> ·{' '}
                      নিট সিট ভাড়া: <strong>{formatTaka(totals.seat)}</strong> ·{' '}
                      মালের ভাড়া: <strong>{formatTaka(totals.cargo)}</strong> ·{' '}
                      নিট জমা: <strong className="text-emerald-700 dark:text-[#22ff66]">{formatTaka(totals.total)}</strong>
                      {totals.grossTotal > totals.total && (
                        <> · যাত্রী আদায়: <strong>{formatTaka(totals.grossTotal)}</strong></>
                      )}
                    </p>
                  </div>
                </div>

                {bookedSeats.length === 0 ? (
                  <div className="text-center py-6 text-xs text-slate-500">
                    এখনও কোনো আসন বা মালামাল বুকিং হয়নি।
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="font-bold">
                          <th className="py-2.5 px-3">টিকিট নং</th>
                          <th className="py-2.5 px-3">কাউন্টার</th>
                          <th className="py-2.5 px-3">যাত্রী ও ফোন</th>
                          <th className="py-2.5 px-3">সিট নম্বর / ধরন</th>
                          <th className="py-2.5 px-3 text-right">সিট ভাড়া</th>
                          <th className="py-2.5 px-3 text-right">মালের ভাড়া</th>
                          <th className="py-2.5 px-3 text-right">মোট টাকা</th>
                          <th className="py-2.5 px-3 text-right">অ্যাকশন</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#b6c5d8] dark:divide-[#4163a1]">
                        {bookedSeats.map((b) => {
                          const fp = getBookingTicketPrintParts(b);
                          return (
                            <tr key={b.id} className="odd:bg-white even:bg-[#f1f5f9] hover:bg-[#eff6ff] transition-colors">
                              <td className="py-2.5 px-3 font-mono font-bold text-slate-900 whitespace-nowrap border-r border-slate-200">
                                {b.ticketNo}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap border-r border-slate-200">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className="w-2.5 h-2.5 rounded-full shrink-0"
                                    style={{ backgroundColor: b.counterColor }}
                                  />
                                  <span className="font-semibold text-slate-800">{b.counterName}</span>
                                </div>
                              </td>
                              <td className="py-2.5 px-3 border-r border-slate-200">
                                <div className="font-medium text-slate-900">{b.passengerName}</div>
                                <div className="text-[10px] text-slate-500">{b.passengerPhone || 'নেই'}</div>
                              </td>
                              <td className="py-2.5 px-3 border-r border-slate-200">
                                {b.seatNumbers.length > 0 ? (
                                  <div className="flex flex-wrap gap-1">
                                    {b.seatNumbers.map((s) => (
                                      <span
                                        key={s}
                                        className="px-1.5 py-0.5 rounded text-[11px] font-bold text-white"
                                        style={{ backgroundColor: b.counterColor }}
                                      >
                                        {s}
                                      </span>
                                    ))}
                                  </div>
                                ) : (
                                  <span className="px-2 py-0.5 rounded bg-[#eff6ff] text-[#1e3a8a] border border-[#bfdbfe] text-[10px] font-bold">
                                    মালামাল বুকিং
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap border-r border-slate-200">
                                <div>{formatTaka(fp.grossSeatFare)}</div>
                                {fp.commissionAmount > 0 && (
                                  <div className="text-[10px] text-[#16a34a]">
                                    নিট {formatTaka(fp.netSeatFare)} (-{toBengaliDigits(fp.commissionPercent)}%)
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right font-semibold text-[#1e3a8a] tabular-nums whitespace-nowrap border-r border-slate-200">
                                {formatTaka(fp.cargoFare)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-black text-[#1d4ed8] tabular-nums whitespace-nowrap border-r border-slate-200">
                                <div>{formatTaka(fp.grossTotalFare)}</div>
                                {fp.commissionAmount > 0 && (
                                  <div className="text-[10px] font-bold text-[#16a34a]">
                                    জমা {formatTaka(fp.netTotalFare)}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center justify-end gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setPrintedBooking(b)}
                                    className="p-1.5 bg-[#eff6ff] hover:bg-[#dbeafe] text-[#1d4ed8] border border-[#bfdbfe] rounded-lg transition-colors cursor-pointer"
                                    title="থার্মাল টিকিট প্রিন্ট করুন"
                                  >
                                    <Printer className="w-3.5 h-3.5" />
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
                                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-bold transition-colors cursor-pointer ${
                                          editingBooking?.id === b.id
                                            ? 'bg-amber-600 text-white border-amber-700'
                                            : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-700'
                                        }`}
                                        title="সিট বা ভাড়া এডিট করুন"
                                      >
                                        <Pencil className="w-3 h-3" />
                                        <span>এডিট</span>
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
                                            className="px-2 py-1 bg-rose-600 hover:bg-rose-700 text-white border border-rose-700 rounded-lg text-[10px] font-bold cursor-pointer"
                                          >
                                            নিশ্চিত?
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setConfirmCancelBookingId(null)}
                                            className="px-1.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-lg text-[10px] font-bold cursor-pointer"
                                          >
                                            না
                                          </button>
                                        </div>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => setConfirmCancelBookingId(b.id)}
                                          className="px-2 py-1 bg-[#f8fafc] dark:bg-[#152647] hover:bg-rose-600 text-rose-700 dark:text-rose-300 hover:text-white border border-[#b6c5d8] dark:border-[#4163a1] rounded-lg transition-colors text-[10px] font-bold cursor-pointer"
                                          title="বাতিল করুন"
                                        >
                                          বাতিল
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
                        <tr className="bg-[#eff6ff] border-t-2 border-[#bfdbfe] font-black text-[#1e3a8a]">
                          <td colSpan={4} className="py-2.5 px-3 text-right border-r border-[#bfdbfe]">
                            সর্বমোট নিট জমা হিসাব:
                          </td>
                          <td className="py-2.5 px-3 text-right text-[#1e3a8a] tabular-nums whitespace-nowrap border-r border-[#bfdbfe]">
                            {formatTaka(totals.seat)}
                          </td>
                          <td className="py-2.5 px-3 text-right text-[#1e3a8a] tabular-nums whitespace-nowrap border-r border-[#bfdbfe]">
                            {formatTaka(totals.cargo)}
                          </td>
                          <td className="py-2.5 px-3 text-right text-[#1d4ed8] tabular-nums whitespace-nowrap border-r border-[#bfdbfe]">
                            {formatTaka(totals.total)}
                          </td>
                          <td />
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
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
