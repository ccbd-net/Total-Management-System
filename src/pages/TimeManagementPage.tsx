import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Plus,
  Search,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Edit3,
  Trash2,
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  Ban,
  Send,
  ArrowUp,
  ArrowDown,
  X,
  MapPin,
  Save,
  BellRing,
  Timer,
  Bus,
  Route as RouteIcon,
} from 'lucide-react';
import { api } from '../services/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useRealtime } from '../context/RealtimeContext.tsx';
import type { NavTab } from '../components/Sidebar.tsx';
import { DateInput } from '../components/DateInput.tsx';
import { GoogleRouteEtaPlanner } from '../components/GoogleMapsCounterTools.tsx';
import { CounterDepartureNowModal } from '../components/CounterDepartureNowModal.tsx';
import {
  addMinutesToClock12H,
  computeCounterBookingTimingStats,
  getTodayDhakaDateKey,
  resolveCounterEtaInfo,
} from '../utils/departureTiming.ts';
import { formatBengaliDate, formatTime12Hour } from '../utils/formatters.ts';
import {
  buildRouteCounterPlan,
  counterMatchesPlaceName,
  formatCounterSerial,
  sortCountersBySerial,
} from '../utils/counterSort.ts';
import {
  groupSchedulesByRouteNumber,
  stripRouteNumberPrefix,
} from '../utils/routeSort.ts';
import type {
  Booking,
  Counter,
  CounterDepartureLog,
  RouteItem,
  RouteStoppageTime,
  RouteTimeSchedule,
  RouteTimeStatus,
  Schedule,
  Vehicle,
} from '../types/index.ts';

interface TimeManagementPageProps {
  onNavigateTo?: (tab: NavTab) => void;
}

type TimeSubTab = 'live_departures' | 'google_route_eta' | 'schedules';
type TimePeriodFilter = 'ALL' | 'MORNING' | 'NOON' | 'EVENING';

function toBengaliDigits(val: number | string): string {
  const map: Record<string, string> = {
    '0': '০',
    '1': '১',
    '2': '২',
    '3': '৩',
    '4': '৪',
    '5': '৫',
    '6': '৬',
    '7': '৭',
    '8': '৮',
    '9': '৯',
  };
  return String(val).replace(/[0-9]/g, (d) => map[d] || d);
}

function parseTimeToMinutes(raw: string): number | null {
  const cleaned = String(raw || '').trim();
  const match = cleaned.match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i);
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (isNaN(hours) || isNaN(minutes) || minutes < 0 || minutes > 59) return null;
  const meridiem = (match[3] || '').toUpperCase();
  if (meridiem === 'PM' && hours < 12) hours += 12;
  if (meridiem === 'AM' && hours === 12) hours = 0;
  if (!meridiem && (hours < 0 || hours > 23)) return null;
  return hours * 60 + minutes;
}

function formatMinutesTo12H(totalMinutes: number): string {
  const norm = ((totalMinutes % 1440) + 1440) % 1440;
  const h24 = Math.floor(norm / 60);
  const mins = norm % 60;
  const meridiem = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${String(mins).padStart(2, '0')} ${meridiem}`;
}

function formatDurationBn(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes || 0));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${toBengaliDigits(m)} মি.`;
  if (m === 0) return `${toBengaliDigits(h)} ঘণ্টা`;
  return `${toBengaliDigits(h)} ঘণ্টা ${toBengaliDigits(m)} মি.`;
}

function getPeriodOfTime(rawTime: string): TimePeriodFilter {
  const mins = parseTimeToMinutes(rawTime);
  if (mins === null) return 'MORNING';
  if (mins >= 300 && mins < 720) return 'MORNING'; // 5:00 AM - 11:59 AM
  if (mins >= 720 && mins < 1020) return 'NOON';   // 12:00 PM - 4:59 PM
  return 'EVENING';                                 // 5:00 PM - 4:59 AM
}

interface EditableStopRow {
  id: string;
  stopName: string;
  offsetMinutes: number;
  haltMinutes: number;
  notes: string;
}

export const TimeManagementPage: React.FC<TimeManagementPageProps> = ({ onNavigateTo }) => {
  const { user, canManageTrips, canDeleteTrips, isMasterAdmin, isCoordinator, isSupervisor } = useAuth();
  const { timeScheduleVersion, departureVersion, sendMessage } = useRealtime();

  const [activeSubTab, setActiveSubTab] = useState<TimeSubTab>('live_departures');

  const [schedules, setSchedules] = useState<RouteTimeSchedule[]>([]);
  const [routes, setRoutes] = useState<RouteItem[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [counters, setCounters] = useState<Counter[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [seeding, setSeeding] = useState<boolean>(false);
  const [bannerMsg, setBannerMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Live Counter Departure Now-Time Database State
  const [liveDate, setLiveDate] = useState<string>(() => getTodayDhakaDateKey());
  const [liveDirection, setLiveDirection] = useState<'ALL' | 'UP' | 'DOWN'>('ALL');
  const [liveVehicleFilter, setLiveVehicleFilter] = useState<string>('ALL');
  const [liveTrips, setLiveTrips] = useState<Schedule[]>([]);
  const [liveLogs, setLiveLogs] = useState<CounterDepartureLog[]>([]);
  const [liveLoading, setLiveLoading] = useState<boolean>(false);
  const [expandedTripIds, setExpandedTripIds] = useState<Record<string, boolean>>({});
  const [bookingsByScheduleId, setBookingsByScheduleId] = useState<Record<string, Booking[]>>({});
  const [loadingBookingsForId, setLoadingBookingsForId] = useState<string | null>(null);
  const [nowModalTarget, setNowModalTarget] = useState<{
    schedule: Schedule;
    counter: Counter;
    resolvedEtaMinutes?: number | null;
    isOriginCounter?: boolean;
  } | null>(null);

  // Google Maps Route ETA Sub-Tab Direction
  const [mapEtaDirection, setMapEtaDirection] = useState<'UP' | 'DOWN'>('UP');

  // Filters
  const [directionFilter, setDirectionFilter] = useState<'ALL' | 'UP' | 'DOWN'>('ALL');
  const [routeFilter, setRouteFilter] = useState<string>('ALL');
  const [periodFilter, setPeriodFilter] = useState<TimePeriodFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Expanded Stoppage Timelines & Collapsible Route Drawers
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [expandedLiveRouteDrawers, setExpandedLiveRouteDrawers] = useState<Record<string, boolean>>({});
  const [expandedScheduleRouteDrawers, setExpandedScheduleRouteDrawers] = useState<Record<string, boolean>>({});

  // Quick Delay Popover/Row Editor
  const [delayEditId, setDelayEditId] = useState<string | null>(null);
  const [delayInputMinutes, setDelayInputMinutes] = useState<number>(0);
  const [delayInputReason, setDelayInputReason] = useState<string>('');
  const [delaySaving, setDelaySaving] = useState<boolean>(false);

  // Confirm Delete Inline
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Add / Edit Modal State
  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [editingScheduleId, setEditingScheduleId] = useState<string | null>(null);
  const [formRouteId, setFormRouteId] = useState<string>('');
  const [formRouteName, setFormRouteName] = useState<string>('');
  const [formDirection, setFormDirection] = useState<'UP' | 'DOWN'>('UP');
  const [formDepartureTime, setFormDepartureTime] = useState<string>('07:00 AM');
  const [formCoachLabel, setFormCoachLabel] = useState<string>('');
  const [formVehicleRegNo, setFormVehicleRegNo] = useState<string>('');
  const [formTotalDuration, setFormTotalDuration] = useState<number>(150);
  const [formStatus, setFormStatus] = useState<RouteTimeStatus>('on_time');
  const [formDelayMinutes, setFormDelayMinutes] = useState<number>(0);
  const [formDelayReason, setFormDelayReason] = useState<string>('');
  const [formStoppages, setFormStoppages] = useState<EditableStopRow[]>([]);
  const [savingForm, setSavingForm] = useState<boolean>(false);

  const showToast = (type: 'success' | 'error', text: string) => {
    setBannerMsg({ type, text });
    window.setTimeout(() => {
      setBannerMsg((cur) => (cur?.text === text ? null : cur));
    }, 4500);
  };

  const canRecordForCounter = useCallback(
    (counterId: string) => {
      if (isMasterAdmin || isCoordinator || isSupervisor) return true;
      if (user?.role === 'booking_point' && user?.counterId === counterId) return true;
      return false;
    },
    [isMasterAdmin, isCoordinator, isSupervisor, user?.role, user?.counterId]
  );

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [tsRes, rRes, vRes, cRes] = await Promise.all([
        api.getTimeSchedules(),
        api.getRoutes().catch(() => ({ routes: [] })),
        api.getVehicles().catch(() => ({ vehicles: [] })),
        api.getCounters().catch(() => ({ counters: [] })),
      ]);
      setSchedules(tsRes.schedules || []);
      const routeList = Array.isArray((rRes as any)?.routes)
        ? (rRes as any).routes
        : Array.isArray(rRes)
        ? rRes
        : [];
      const vehicleList = Array.isArray((vRes as any)?.vehicles)
        ? (vRes as any).vehicles
        : Array.isArray(vRes)
        ? vRes
        : [];
      const counterList = Array.isArray((cRes as any)?.counters)
        ? (cRes as any).counters
        : [];
      setRoutes(routeList);
      setVehicles(vehicleList);
      setCounters(counterList);
    } catch (err: any) {
      showToast('error', err?.message || 'টাইম ম্যানেজমেন্ট ডাটা লোড করা যায়নি।');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  const loadLiveDepartures = useCallback(
    async (silent = false) => {
      if (!silent) setLiveLoading(true);
      try {
        const [tripRes, depRes] = await Promise.all([
          api.getSchedules({ date: liveDate, exactDateOnly: true }),
          api.getCounterDepartures({
            date: liveDate,
            ...(liveDirection !== 'ALL' ? { direction: liveDirection } : {}),
            ...(liveVehicleFilter !== 'ALL' ? { vehicleRegNo: liveVehicleFilter } : {}),
          }),
        ]);
        setLiveTrips(tripRes?.schedules || []);
        setLiveLogs(depRes?.logs || []);
      } catch (err: any) {
        if (!silent) {
          showToast('error', err?.message || 'লাইভ গাড়ি ছাড়ার লগ লোড করা যায়নি।');
        }
      } finally {
        if (!silent) setLiveLoading(false);
      }
    },
    [liveDate, liveDirection, liveVehicleFilter]
  );

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  useEffect(() => {
    loadLiveDepartures(false);
  }, [loadLiveDepartures]);

  // Real-time refresh when another manager updates a schedule or counter departure over WebSocket
  useEffect(() => {
    if (timeScheduleVersion > 0) {
      loadData(true);
    }
  }, [timeScheduleVersion, loadData]);

  useEffect(() => {
    if (departureVersion > 0) {
      loadLiveDepartures(true);
    }
  }, [departureVersion, loadLiveDepartures]);

  const handleToggleLiveTripExpand = async (trip: Schedule) => {
    const nextOpen = !expandedTripIds[trip.id];
    setExpandedTripIds((prev) => ({ ...prev, [trip.id]: nextOpen }));
    if (nextOpen && !bookingsByScheduleId[trip.id]) {
      setLoadingBookingsForId(trip.id);
      try {
        const detail = await api.getScheduleDetails(trip.id);
        setBookingsByScheduleId((prev) => ({
          ...prev,
          [trip.id]: detail?.bookings || [],
        }));
      } catch {
        // Fallback smoothly without crashing
      } finally {
        setLoadingBookingsForId((cur) => (cur === trip.id ? null : cur));
      }
    }
  };

  const filteredLiveTrips = useMemo(() => {
    return liveTrips
      .filter((t) => t.status !== 'cancelled')
      .filter((t) => (liveDirection === 'ALL' ? true : t.direction === liveDirection))
      .filter((t) =>
        liveVehicleFilter === 'ALL' ? true : (t.vehicleRegNo || '') === liveVehicleFilter
      )
      .sort((a, b) => {
        const ma = parseTimeToMinutes(a.departureTime) ?? 0;
        const mb = parseTimeToMinutes(b.departureTime) ?? 0;
        return ma - mb;
      });
  }, [liveTrips, liveDirection, liveVehicleFilter]);

  const liveVehicleOptions = useMemo(() => {
    const set = new Set<string>();
    liveTrips.forEach((t) => {
      if (t.vehicleRegNo) set.add(t.vehicleRegNo);
    });
    liveLogs.forEach((l) => {
      if (l.vehicleRegNo) set.add(l.vehicleRegNo);
    });
    return Array.from(set).sort();
  }, [liveTrips, liveLogs]);

  const filteredSchedules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return schedules.filter((item) => {
      if (directionFilter !== 'ALL' && item.direction !== directionFilter) return false;
      if (routeFilter !== 'ALL' && item.routeId !== routeFilter && item.routeName !== routeFilter) {
        return false;
      }
      if (periodFilter !== 'ALL' && getPeriodOfTime(item.departureTime) !== periodFilter) {
        return false;
      }
      if (q) {
        const stopMatch = (item.stoppages || []).some((s) =>
          s.stopName.toLowerCase().includes(q)
        );
        const hay = `${item.routeName} ${item.coachLabel || ''} ${item.vehicleRegNo || ''} ${item.departureTime}`.toLowerCase();
        if (!hay.includes(q) && !stopMatch) return false;
      }
      return true;
    });
  }, [schedules, directionFilter, routeFilter, periodFilter, searchQuery]);

  // Stats
  const stats = useMemo(() => {
    const total = schedules.length;
    const delayed = schedules.filter((s) => s.status === 'delayed' || s.delayMinutes > 0).length;
    const cancelled = schedules.filter((s) => s.status === 'cancelled').length;
    const onTime = Math.max(0, total - delayed - cancelled);

    const nowDhaka = new Date(Date.now() + 6 * 3600 * 1000);
    const currentMinutes = nowDhaka.getUTCHours() * 60 + nowDhaka.getUTCMinutes();
    const activeSlots = schedules
      .filter((s) => s.status !== 'cancelled')
      .map((s) => ({ item: s, mins: parseTimeToMinutes(s.departureTime) }))
      .filter((x): x is { item: RouteTimeSchedule; mins: number } => x.mins !== null)
      .sort((a, b) => a.mins - b.mins);

    const upcoming = activeSlots.find((x) => x.mins >= currentMinutes) || activeSlots[0] || null;
    return { total, onTime, delayed, cancelled, upcoming };
  }, [schedules]);

  const routeOptions = useMemo(() => {
    const map = new Map<string, string>();
    routes.forEach((r) => map.set(r.id, r.name));
    schedules.forEach((s) => {
      if (!map.has(s.routeId)) map.set(s.routeId, s.routeName);
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [routes, schedules]);

  const buildDefaultStoppagesFromRoute = (route?: RouteItem): EditableStopRow[] => {
    if (!route) {
      return [
        { id: `stp-new-0`, stopName: 'শুরুর স্ট্যান্ড', offsetMinutes: 0, haltMinutes: 0, notes: '' },
        { id: `stp-new-1`, stopName: 'গন্তব্য স্ট্যান্ড', offsetMinutes: 120, haltMinutes: 0, notes: '' },
      ];
    }
    const rawStops = [
      route.origin,
      ...(Array.isArray(route.intermediateStops) ? route.intermediateStops : []),
      route.destination,
    ]
      .map((s) => String(s || '').trim())
      .filter(Boolean);
    const deduped: string[] = [];
    for (const s of rawStops) {
      if (deduped[deduped.length - 1] !== s) deduped.push(s);
    }
    const estTotal =
      route.distanceKm && route.distanceKm > 0
        ? Math.max(60, Math.round((route.distanceKm / 45) * 60))
        : Math.max(90, (deduped.length - 1) * 25);

    return deduped.map((stopName, idx) => {
      const ratio = deduped.length > 1 ? idx / (deduped.length - 1) : 0;
      const offset = idx === 0 ? 0 : Math.round((estTotal * ratio) / 5) * 5;
      const isTerm = idx === 0 || idx === deduped.length - 1;
      return {
        id: `stp-new-${idx}-${Date.now()}`,
        stopName,
        offsetMinutes: offset,
        haltMinutes: isTerm ? 0 : 2,
        notes: '',
      };
    });
  };

  const openCreateModal = () => {
    const firstRoute = routes[0];
    const defaultStops = buildDefaultStoppagesFromRoute(firstRoute);
    const maxOffset =
      defaultStops.length > 0 ? defaultStops[defaultStops.length - 1].offsetMinutes : 120;
    setEditingScheduleId(null);
    setFormRouteId(firstRoute?.id || 'custom');
    setFormRouteName(firstRoute?.name || '');
    setFormDirection(firstRoute?.direction === 'DOWN' ? 'DOWN' : 'UP');
    setFormDepartureTime('07:00 AM');
    setFormCoachLabel('');
    setFormVehicleRegNo('');
    setFormTotalDuration(maxOffset || 120);
    setFormStatus('on_time');
    setFormDelayMinutes(0);
    setFormDelayReason('');
    setFormStoppages(defaultStops);
    setModalOpen(true);
  };

  const openEditModal = (item: RouteTimeSchedule) => {
    setEditingScheduleId(item.id);
    setFormRouteId(item.routeId);
    setFormRouteName(item.routeName);
    setFormDirection(item.direction);
    setFormDepartureTime(item.departureTime);
    setFormCoachLabel(item.coachLabel || '');
    setFormVehicleRegNo(item.vehicleRegNo || '');
    setFormTotalDuration(item.totalDurationMinutes || 120);
    setFormStatus(item.status || 'on_time');
    setFormDelayMinutes(item.delayMinutes || 0);
    setFormDelayReason(item.delayReason || '');
    setFormStoppages(
      (item.stoppages || []).map((s, idx) => ({
        id: s.id || `stp-edit-${idx}`,
        stopName: s.stopName,
        offsetMinutes: s.offsetMinutes,
        haltMinutes: s.haltMinutes,
        notes: s.notes || '',
      }))
    );
    setModalOpen(true);
  };

  const handleRouteSelectChange = (selectedId: string) => {
    setFormRouteId(selectedId);
    const matched = routes.find((r) => r.id === selectedId);
    if (matched) {
      setFormRouteName(matched.name);
      setFormDirection(matched.direction === 'DOWN' ? 'DOWN' : 'UP');
      if (!editingScheduleId) {
        const stops = buildDefaultStoppagesFromRoute(matched);
        setFormStoppages(stops);
        if (stops.length > 0) {
          setFormTotalDuration(stops[stops.length - 1].offsetMinutes || 120);
        }
      }
    }
  };

  const handleSeedFromRoutes = async () => {
    setSeeding(true);
    try {
      const res = await api.seedTimeSchedulesFromRoutes();
      setSchedules(res.schedules || []);
      if (res.createdCount > 0) {
        showToast(
          'success',
          `বিদ্যমান রুট থেকে ${toBengaliDigits(res.createdCount)}টি সময়সূচি অটো-যুক্ত হয়েছে!`
        );
      } else {
        showToast('success', 'সব সক্রিয় রুটের সময়সূচি ইতোমধ্যেই যুক্ত আছে।');
      }
    } catch (err: any) {
      showToast('error', err?.message || 'অটো-যুক্ত করতে সমস্যা হয়েছে।');
    } finally {
      setSeeding(false);
    }
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formRouteName.trim() || !formDepartureTime.trim()) {
      showToast('error', 'রুট এবং গাড়ি ছাড়ার সময় অবশ্যই দিন।');
      return;
    }

    setSavingForm(true);
    try {
      const cleanStoppages: Array<Partial<RouteStoppageTime>> = formStoppages
        .filter((s) => s.stopName.trim())
        .map((s, idx) => ({
          id: s.id,
          stopName: s.stopName.trim(),
          orderIndex: idx,
          offsetMinutes: Math.max(0, Number(s.offsetMinutes) || 0),
          haltMinutes: Math.max(0, Number(s.haltMinutes) || 0),
          notes: s.notes.trim() || undefined,
        }));

      const payload = {
        routeId: formRouteId || 'custom',
        routeName: formRouteName.trim(),
        direction: formDirection,
        departureTime: formDepartureTime.trim(),
        coachLabel: formCoachLabel.trim() || undefined,
        vehicleRegNo: formVehicleRegNo.trim() || undefined,
        totalDurationMinutes: Math.max(10, Number(formTotalDuration) || 120),
        status: formStatus,
        delayMinutes: formStatus === 'on_time' ? 0 : Math.max(0, Number(formDelayMinutes) || 0),
        delayReason: formDelayReason.trim() || undefined,
        stoppages: cleanStoppages,
      };

      if (editingScheduleId) {
        const res = await api.updateTimeSchedule(editingScheduleId, payload);
        setSchedules((prev) =>
          prev.map((item) => (item.id === res.schedule.id ? res.schedule : item))
        );
        showToast('success', 'সময়সূচি সফলভাবে আপডেট করা হয়েছে।');
      } else {
        const res = await api.createTimeSchedule(payload);
        setSchedules((prev) => [...prev, res.schedule]);
        showToast('success', 'নতুন সময়সূচি যুক্ত করা হয়েছে।');
      }
      setModalOpen(false);
    } catch (err: any) {
      showToast('error', err?.message || 'সময়সূচি সেভ করতে সমস্যা হয়েছে।');
    } finally {
      setSavingForm(false);
    }
  };

  const handleDeleteSchedule = async (id: string) => {
    try {
      await api.deleteTimeSchedule(id);
      setSchedules((prev) => prev.filter((s) => s.id !== id));
      setConfirmDeleteId(null);
      showToast('success', 'সময়সূচি মুছে ফেলা হয়েছে।');
    } catch (err: any) {
      showToast('error', err?.message || 'মুছে ফেলা যায়নি।');
    }
  };

  const openDelayEditor = (item: RouteTimeSchedule) => {
    if (delayEditId === item.id) {
      setDelayEditId(null);
      return;
    }
    setDelayEditId(item.id);
    setDelayInputMinutes(item.delayMinutes || 0);
    setDelayInputReason(item.delayReason || '');
  };

  const handleSaveLiveDelay = async (item: RouteTimeSchedule, broadcastToChat: boolean) => {
    setDelaySaving(true);
    try {
      const delayMins = Math.max(0, Math.round(Number(delayInputMinutes) || 0));
      const nextStatus: RouteTimeStatus = delayMins > 0 ? 'delayed' : 'on_time';
      const res = await api.updateTimeSchedule(item.id, {
        delayMinutes: delayMins,
        status: nextStatus,
        delayReason: delayMins > 0 ? delayInputReason.trim() : '',
      });
      setSchedules((prev) => prev.map((s) => (s.id === item.id ? res.schedule : s)));

      if (broadcastToChat) {
        const dirText = item.direction === 'UP' ? 'আপ' : 'ডাউন';
        const baseMin = parseTimeToMinutes(item.departureTime);
        const newTime =
          baseMin !== null && delayMins > 0
            ? formatMinutesTo12H(baseMin + delayMins)
            : item.departureTime;

        const msgText =
          delayMins > 0
            ? `[সময় আপডেট] ${item.routeName} (${dirText}) — ${item.departureTime} এর গাড়ি ${toBengaliDigits(
                delayMins
              )} মিনিট বিলম্বে ${newTime} এ ছাড়বে${
                delayInputReason.trim() ? ` (${delayInputReason.trim()})` : ''
              }।`
            : `[সময় আপডেট] ${item.routeName} (${dirText}) — ${item.departureTime} এর গাড়ি সময়মত ছেড়ে যাবে/চলছে।`;

        await sendMessage({
          text: msgText,
          priority: delayMins >= 15 ? 'urgent' : 'normal',
          routeId: item.routeId,
          routeName: item.routeName,
          tripTime: item.departureTime,
        });
        showToast('success', 'সময় আপডেট সেভ হয়েছে এবং গ্রুপ মেসেজে জানানো হয়েছে!');
      } else {
        showToast('success', 'লাইভ সময় স্ট্যাটাস আপডেট হয়েছে।');
      }
      setDelayEditId(null);
    } catch (err: any) {
      showToast('error', err?.message || 'সময় আপডেট করা যায়নি।');
    } finally {
      setDelaySaving(false);
    }
  };

  const addModalStopRow = () => {
    const lastOffset =
      formStoppages.length > 0 ? formStoppages[formStoppages.length - 1].offsetMinutes : 0;
    setFormStoppages((prev) => [
      ...prev,
      {
        id: `stp-new-${Date.now()}-${prev.length}`,
        stopName: '',
        offsetMinutes: lastOffset + 20,
        haltMinutes: 2,
        notes: '',
      },
    ]);
  };

  const moveModalStopRow = (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= formStoppages.length) return;
    setFormStoppages((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
  };

  const renderStatusChip = (item: RouteTimeSchedule) => {
    if (item.status === 'cancelled') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10.5px] font-extrabold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-700/60 whitespace-nowrap">
          <Ban className="w-3 h-3" />
          বাতিল
        </span>
      );
    }
    if (item.status === 'delayed' || item.delayMinutes > 0) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10.5px] font-extrabold bg-amber-50 text-amber-800 border border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700/60 font-mono tabular-nums whitespace-nowrap">
          <AlertTriangle className="w-3 h-3" />
          +{toBengaliDigits(item.delayMinutes)} মি. বিলম্ব
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10.5px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-[#22ff66] dark:border-emerald-700/60 whitespace-nowrap">
        <CheckCircle2 className="w-3 h-3" />
        সময়মত
      </span>
    );
  };

  return (
    <div className="space-y-2.5">
      {/* Top Bevel Banner Card (Responsive non-overlapping mobile header) */}
      <div className="vms-seatplan-route-card rounded-2xl overflow-hidden">
        <div className="px-2.5 sm:px-3 py-2 flex flex-col lg:flex-row lg:items-center justify-between gap-2 bg-[#f8fafc] dark:bg-[#0d1c36] border-b border-slate-200/70 dark:border-[#1c335a]">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl vms-bevel-btn flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4 text-[#1d4ed8] dark:text-[#00f0ff]" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                টাইম ম্যানেজমেন্ট ডাটাবেইজ — রুট ও স্টপেজ সময়সূচি
              </h2>
              <p className="hidden sm:block text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 truncate">
                সকল রুটের বাস ছাড়ার সময়, স্টপেজ টাইমলাইন ও লাইভ বিলম্ব নিয়ন্ত্রণ
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-0.5 lg:pb-0">
            <button
              type="button"
              onClick={() => loadData(false)}
              className="vms-bevel-btn min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              title="রিফ্রেশ"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>রিফ্রেশ</span>
            </button>

            {onNavigateTo && (
              <button
                type="button"
                onClick={() => onNavigateTo('team_messaging')}
                className="vms-bevel-btn min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-extrabold text-[#1d4ed8] dark:text-[#5ceeff] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <BellRing className="w-3.5 h-3.5 shrink-0" />
                <span>গ্রুপ মেসেজ</span>
              </button>
            )}

            {canManageTrips && (
              <>
                <button
                  type="button"
                  onClick={handleSeedFromRoutes}
                  disabled={seeding}
                  className="vms-bevel-btn min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-extrabold text-emerald-700 dark:text-[#22ff66] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>{seeding ? 'যুক্ত হচ্ছে...' : 'রুট থেকে অটো-যুক্ত'}</span>
                </button>
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="min-h-[32px] px-2.5 py-1 rounded-lg bg-[#15803d] hover:bg-[#166534] text-white text-[11px] font-extrabold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>নতুন সময়সূচি</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Main Page Sub-Tabs (Single-line compact strip) */}
        <div className="px-2.5 py-1.5 border-b border-slate-200/70 dark:border-[#1c335a] flex items-center overflow-x-auto">
          <div className="vms-tab-group p-1 rounded-xl flex items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveSubTab('live_departures')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer ${
                activeSubTab === 'live_departures' ? 'vms-tab-selected' : 'vms-tab-idle'
              }`}
            >
              <Timer className="w-3.5 h-3.5 shrink-0" />
              <span>লাইভ ছাড়ার লগ (Now Time)</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('google_route_eta')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer ${
                activeSubTab === 'google_route_eta' ? 'vms-tab-selected' : 'vms-tab-idle'
              }`}
            >
              <RouteIcon className="w-3.5 h-3.5 shrink-0" />
              <span>গুগোল ম্যাপস রুট ও সময়</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('schedules')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer ${
                activeSubTab === 'schedules' ? 'vms-tab-selected' : 'vms-tab-idle'
              }`}
            >
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span>রুট ও স্টপেজ সময়সূচি</span>
            </button>
          </div>
        </div>

        {/* Summary Metrics Strip (schedules tab) */}
        {activeSubTab === 'schedules' && (
          <>
            <div className="p-2 grid grid-cols-2 sm:grid-cols-4 gap-1.5 border-b border-slate-200/70 dark:border-[#1c335a]">
              <div className="vms-bevel-card rounded-lg px-2.5 py-1.5">
                <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                  মোট সময়সূচি স্লট
                </div>
                <div className="text-sm sm:text-base font-extrabold font-mono tabular-nums text-slate-900 dark:text-white leading-tight mt-0.5">
                  {toBengaliDigits(stats.total)} টি
                </div>
              </div>
              <div className="vms-bevel-card rounded-lg px-2.5 py-1.5">
                <div className="text-[10px] font-bold text-emerald-700 dark:text-[#22ff66]">
                  সময়মত সচল
                </div>
                <div className="text-sm sm:text-base font-extrabold font-mono tabular-nums text-emerald-700 dark:text-[#22ff66] leading-tight mt-0.5">
                  {toBengaliDigits(stats.onTime)} টি
                </div>
              </div>
              <div className="vms-bevel-card rounded-lg px-2.5 py-1.5">
                <div className="text-[10px] font-bold text-amber-700 dark:text-amber-300">
                  বিলম্বিত (Delayed)
                </div>
                <div className="text-sm sm:text-base font-extrabold font-mono tabular-nums text-amber-700 dark:text-amber-300 leading-tight mt-0.5">
                  {toBengaliDigits(stats.delayed)} টি
                </div>
              </div>
              <div className="vms-bevel-card rounded-lg px-2.5 py-1.5">
                <div className="text-[10px] font-bold text-[#1d4ed8] dark:text-[#5ceeff]">
                  পরবর্তী সম্ভাব্য গাড়ি
                </div>
                <div className="text-[11px] sm:text-xs font-extrabold font-mono tabular-nums text-[#1d4ed8] dark:text-[#5ceeff] mt-0.5 truncate">
                  {stats.upcoming
                    ? `${stats.upcoming.item.departureTime} · ${stats.upcoming.item.routeName}`
                    : 'সময়সূচি নেই'}
                </div>
              </div>
            </div>

            {/* Filter Controls */}
            <div className="p-2 flex flex-col lg:flex-row lg:items-center gap-1.5">
              <div className="flex items-center gap-1.5 overflow-x-auto shrink-0">
                <div className="vms-tab-group p-0.5 rounded-lg flex items-center gap-0.5 shrink-0">
                  {(['ALL', 'UP', 'DOWN'] as const).map((dir) => (
                    <button
                      key={dir}
                      type="button"
                      onClick={() => setDirectionFilter(dir)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-extrabold whitespace-nowrap shrink-0 cursor-pointer ${
                        directionFilter === dir ? 'vms-tab-selected' : 'vms-tab-idle'
                      }`}
                    >
                      {dir === 'ALL' ? 'সকল দিক' : dir === 'UP' ? 'আপ (UP)' : 'ডাউন (DOWN)'}
                    </button>
                  ))}
                </div>

                <div className="vms-tab-group p-0.5 rounded-lg flex items-center gap-0.5 shrink-0">
                  {(
                    [
                      { id: 'ALL', label: 'সব সময়' },
                      { id: 'MORNING', label: 'সকাল' },
                      { id: 'NOON', label: 'দুপুর' },
                      { id: 'EVENING', label: 'বিকাল/রাত' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPeriodFilter(p.id)}
                      className={`px-2 py-1 rounded-md text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                        periodFilter === p.id ? 'vms-tab-selected' : 'vms-tab-idle'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-1.5 flex-1 min-w-0">
                <select
                  value={routeFilter}
                  onChange={(e) => setRouteFilter(e.target.value)}
                  className="h-8 px-2 rounded-lg border border-slate-300 dark:border-[#2a4575] bg-white dark:bg-[#0d1c36] text-[11px] font-bold text-slate-800 dark:text-slate-100 shrink-0 max-w-[140px] sm:max-w-none"
                >
                  <option value="ALL">সকল রুট</option>
                  {routeOptions.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>

                <div className="relative flex-1 min-w-0">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="রুট, স্টপেজ, সময় বা কোচ..."
                    className="w-full h-8 pl-8 pr-2.5 rounded-lg border border-slate-300 dark:border-[#2a4575] bg-white dark:bg-[#0d1c36] text-[11px] font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                  />
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Inline Notification Banner */}
      {bannerMsg && (
        <div
          className={`rounded-xl px-3.5 py-2.5 text-xs font-extrabold flex items-center justify-between gap-2 border ${
            bannerMsg.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-[#22ff66] dark:border-emerald-700/60'
              : 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-700/60'
          }`}
        >
          <span>{bannerMsg.text}</span>
          <button
            type="button"
            onClick={() => setBannerMsg(null)}
            className="no-bevel p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* TAB 1: Live Counter Departure (Now Time) Database */}
      {activeSubTab === 'live_departures' && (
        <div className="space-y-2">
          {/* Date, Direction & Vehicle Filter Bar */}
          <div className="vms-seatplan-route-card rounded-xl p-2 flex flex-col lg:flex-row lg:items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <div className="flex items-center gap-1 bg-white dark:bg-[#0d1c36] border border-slate-300 dark:border-[#2a4575] rounded-lg px-2 h-8 shrink-0">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap">তারিখ:</span>
                <DateInput
                  value={liveDate}
                  onChange={(e) => setLiveDate(e.target.value)}
                  className="text-[11px] font-extrabold font-mono text-[#1d4ed8] dark:text-[#5ceeff] bg-transparent"
                />
              </div>

              <div className="vms-tab-group p-0.5 rounded-lg flex items-center gap-0.5 shrink-0">
                {(['ALL', 'UP', 'DOWN'] as const).map((dir) => (
                  <button
                    key={dir}
                    type="button"
                    onClick={() => setLiveDirection(dir)}
                    className={`px-2 py-1 rounded-md text-[11px] font-extrabold whitespace-nowrap shrink-0 cursor-pointer ${
                      liveDirection === dir ? 'vms-tab-selected' : 'vms-tab-idle'
                    }`}
                  >
                    {dir === 'ALL' ? 'সব দিক' : dir === 'UP' ? 'আপ (UP)' : 'ডাউন (DOWN)'}
                  </button>
                ))}
              </div>

              <select
                value={liveVehicleFilter}
                onChange={(e) => setLiveVehicleFilter(e.target.value)}
                className="h-8 px-2 rounded-lg border border-slate-300 dark:border-[#2a4575] bg-white dark:bg-[#0d1c36] text-[11px] font-bold text-slate-800 dark:text-slate-100 shrink-0"
              >
                <option value="ALL">সকল গাড়ি ({toBengaliDigits(liveVehicleOptions.length)})</option>
                {liveVehicleOptions.map((reg) => (
                  <option key={reg} value={reg}>
                    {reg}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between lg:justify-end gap-2 text-[11px] font-bold text-slate-700 dark:text-slate-200">
              <div className="flex items-center gap-1.5 whitespace-nowrap">
                <span>মোট ট্রিপ: {toBengaliDigits(filteredLiveTrips.length)}টি</span>
                <span className="text-slate-400">·</span>
                <span className="text-emerald-700 dark:text-[#22ff66]">
                  ছাড়ার লগ: {toBengaliDigits(liveLogs.length)}টি
                </span>
              </div>
              <button
                type="button"
                onClick={() => loadLiveDepartures(false)}
                className="vms-bevel-btn h-7 px-2 rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${liveLoading ? 'animate-spin' : ''}`} />
                <span>রিফ্রেশ</span>
              </button>
            </div>
          </div>

          {liveLoading && filteredLiveTrips.length === 0 ? (
            <div className="vms-seatplan-route-card rounded-2xl p-6 text-center text-xs font-bold text-slate-500">
              লাইভ গাড়ি ও কাউন্টার ছাড়ার সময় লোড হচ্ছে...
            </div>
          ) : filteredLiveTrips.length === 0 ? (
            <div className="vms-seatplan-route-card rounded-2xl p-6 text-center space-y-1.5">
              <Bus className="w-8 h-8 mx-auto text-slate-400" />
              <div className="text-sm font-extrabold text-slate-800 dark:text-white">
                {formatBengaliDate(liveDate)} তারিখে কোনো ট্রিপ পাওয়া যায়নি
              </div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                শিডিউল মেকার বা ডিজিটাল ট্রিপ চার্ট থেকে ট্রিপ তৈরি করলে এখানে প্রতিটি কাউন্টারের Now Time ট্র্যাক করা যাবে।
              </p>
            </div>
          ) : (
            (() => {
              const physicalCounters = counters.filter(
                (c) => c.status === 'active' && c.counterType !== 'road_booking'
              );
              const liveRouteGroups = groupSchedulesByRouteNumber(filteredLiveTrips);
              const allLiveKeys = liveRouteGroups.map(
                (g) => `${g.trips[0]?.direction || 'UP'}__${g.routeNumber}__${g.routeName}`
              );

              return (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 px-1">
                    <span className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300">
                      রুট ভিত্তিক এক্সেল শিট ড্রয়ার ({toBengaliDigits(liveRouteGroups.length)}টি রুট)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const next: Record<string, boolean> = {};
                          allLiveKeys.forEach((k) => { next[k] = true; });
                          setExpandedLiveRouteDrawers(next);
                        }}
                        className="px-2 py-0.5 vms-bevel-btn rounded text-[10.5px] font-bold text-[#1e3a8a] dark:text-[#5ceeff] whitespace-nowrap cursor-pointer"
                      >
                        সব খুলুন
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const next: Record<string, boolean> = {};
                          allLiveKeys.forEach((k) => { next[k] = false; });
                          setExpandedLiveRouteDrawers(next);
                        }}
                        className="px-2 py-0.5 vms-bevel-btn rounded text-[10.5px] font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap cursor-pointer"
                      >
                        সব বন্ধ করুন
                      </button>
                    </div>
                  </div>
                  {liveRouteGroups.map((group, gIdx) => {
                    const dir = group.trips[0]?.direction || 'UP';
                    const drawerKey = `${dir}__${group.routeNumber}__${group.routeName}`;
                    const isOpen = expandedLiveRouteDrawers[drawerKey] ?? (gIdx === 0);

                    const firstTrip = group.trips[0];
                    const matchedRoute =
                      routes.find(
                        (r) =>
                          r.id === firstTrip?.routeId ||
                          r.name === firstTrip?.routeName ||
                          r.name === group.routeName
                      ) || null;

                    const routeCounters = (() => {
                      if (matchedRoute) {
                        const plan = buildRouteCounterPlan(matchedRoute, physicalCounters, routes);
                        if (plan.orderedCounters.length > 0) {
                          return plan.orderedCounters;
                        }
                      }
                      const sameDir = sortCountersBySerial(
                        physicalCounters.filter((c) => c.tripDirection === dir)
                      );
                      return sameDir.length > 0 ? sameDir : sortCountersBySerial(physicalCounters);
                    })();

                    const colEtas = routeCounters.map((cnt, idx) =>
                      resolveCounterEtaInfo(cnt, idx, routeCounters, matchedRoute)
                    );

                    const lastCounter =
                      routeCounters.length > 0 ? routeCounters[routeCounters.length - 1] : null;
                    const destName = matchedRoute?.destination?.trim() || '';
                    const lastCounterMatchesDest =
                      Boolean(lastCounter && destName) &&
                      counterMatchesPlaceName(lastCounter!, destName);
                    const needsVirtualDestCol = Boolean(destName) && !lastCounterMatchesDest;

                    const virtualDestEtaMins: number | null = (() => {
                      if (!needsVirtualDestCol) return null;
                      if (matchedRoute?.distanceKm && matchedRoute.distanceKm > 0) {
                        return Math.max(15, Math.round((matchedRoute.distanceKm / 42) * 60));
                      }
                      const lastKnownEta = [...colEtas]
                        .reverse()
                        .find((e) => e.minutes !== null)?.minutes;
                      return lastKnownEta !== undefined && lastKnownEta !== null
                        ? lastKnownEta + 20
                        : null;
                    })();

                    const totalGridCols =
                      2 + routeCounters.length + (needsVirtualDestCol ? 1 : 0);

                    return (
                      <div key={drawerKey} className="vms-seatplan-route-card rounded-xl overflow-hidden">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedLiveRouteDrawers((prev) => ({
                              ...prev,
                              [drawerKey]: !(prev[drawerKey] ?? (gIdx === 0)),
                            }))
                          }
                          aria-expanded={isOpen}
                          className={`no-bevel w-full vms-seatplan-route-header cursor-pointer ${
                            !isOpen ? '!border-b-0' : ''
                          }`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0 flex-1">
                            <span className="w-5 h-5 rounded vms-seatplan-block flex items-center justify-center shrink-0 text-slate-800 dark:text-white">
                              {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                            </span>
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-black vms-seatplan-block text-slate-900 dark:text-white shrink-0 whitespace-nowrap">
                              {dir === 'UP' ? 'আপ' : 'ডাউন'} · {toBengaliDigits(group.routeNumber)} নং রুট
                            </span>
                            <span className="font-extrabold text-xs truncate text-slate-900 dark:text-white">
                              {stripRouteNumberPrefix(group.routeName)}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
                            <span className="px-2 py-0.5 rounded vms-seatplan-block text-[10.5px] font-bold">
                              {toBengaliDigits(group.trips.length)}টি ট্রিপ · {toBengaliDigits(routeCounters.length)} কাউন্টার
                            </span>
                            <span className="px-2 py-0.5 rounded vms-seatplan-btn text-[10px] font-extrabold">
                              {isOpen ? 'বন্ধ' : 'খুলুন'}
                            </span>
                          </div>
                        </button>
                        {isOpen && (
                          <div className="overflow-x-auto bg-white dark:bg-[#0b162c]">
                            <table className="w-full border-collapse text-[11px] min-w-[680px]">
                              <thead>
                                <tr className="vms-bevel-header border-b border-slate-300 dark:border-[#2a4575]">
                                  <th className="sticky left-0 z-20 bg-[#edf3ff] dark:bg-[#122548] border-r border-slate-300 dark:border-[#2a4575] py-1.5 px-2 text-left font-extrabold text-slate-900 dark:text-white min-w-[116px] whitespace-nowrap">
                                    গাড়ি নং
                                  </th>
                                  <th className="border-r border-slate-300 dark:border-[#2a4575] py-1.5 px-2 text-center font-extrabold text-slate-900 dark:text-white min-w-[82px] whitespace-nowrap">
                                    ছাড়ার সময়
                                  </th>
                                  {routeCounters.map((cnt, cIdx) => {
                                    const etaInfo = colEtas[cIdx];
                                    const isLastCounterDest =
                                      !needsVirtualDestCol && cIdx === routeCounters.length - 1;
                                    const serial = formatCounterSerial(cnt, false);
                                    return (
                                      <th
                                        key={cnt.id}
                                        className="border-r border-slate-300 dark:border-[#2a4575] py-1 px-1.5 text-center align-top min-w-[104px] max-w-[140px]"
                                      >
                                        <div className="flex items-center justify-center gap-1">
                                          <span
                                            className="w-2 h-2 rounded-full shrink-0"
                                            style={{ backgroundColor: cnt.seatColor }}
                                          />
                                          <span className="font-extrabold text-slate-900 dark:text-white truncate">
                                            {serial ? `${serial}. ` : ''}
                                            {cnt.name}
                                          </span>
                                        </div>
                                        <div className="text-[9.5px] font-bold text-slate-500 dark:text-slate-300 font-mono mt-0.5">
                                          {cIdx === 0
                                            ? 'মূল পয়েন্ট'
                                            : isLastCounterDest
                                            ? `গন্তব্য${etaInfo.minutes !== null ? ` (+${toBengaliDigits(etaInfo.minutes)} মি.)` : ''}`
                                            : etaInfo.minutes !== null
                                            ? `+${toBengaliDigits(etaInfo.minutes)} মি.`
                                            : 'ETA নেই'}
                                        </div>
                                      </th>
                                    );
                                  })}
                                  {needsVirtualDestCol && (
                                    <th className="py-1 px-2 text-center align-top min-w-[96px] bg-slate-100/80 dark:bg-[#0f203d]">
                                      <div className="font-extrabold text-slate-900 dark:text-[#5ceeff] truncate">
                                        গন্তব্য ({destName})
                                      </div>
                                      <div className="text-[9.5px] font-mono font-bold text-slate-500 dark:text-slate-300 mt-0.5">
                                        {virtualDestEtaMins !== null
                                          ? `~+${toBengaliDigits(virtualDestEtaMins)} মি.`
                                          : 'টার্মিনাল'}
                                      </div>
                                    </th>
                                  )}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200 dark:divide-[#1c335a]">
                                {group.trips.map((trip, tIdx) => {
                                  const tripLogs = liveLogs.filter((l) => l.scheduleId === trip.id);
                                  const logByCounterId: Record<string, CounterDepartureLog> = {};
                                  tripLogs.forEach((l) => {
                                    logByCounterId[l.counterId] = l;
                                  });

                                  const isExpanded = Boolean(expandedTripIds[trip.id]);
                                  const tripBookings = bookingsByScheduleId[trip.id] || [];
                                  const bookingStats = isExpanded
                                    ? computeCounterBookingTimingStats(
                                        trip,
                                        routeCounters,
                                        tripBookings,
                                        tripLogs,
                                        matchedRoute
                                      )
                                    : null;

                                  const rowBg =
                                    tIdx % 2 === 0
                                      ? 'bg-white dark:bg-[#0b162c]'
                                      : 'bg-slate-50/75 dark:bg-[#0e1c36]';

                                  return (
                                    <React.Fragment key={trip.id}>
                                      <tr className={`${rowBg} hover:bg-sky-50/50 dark:hover:bg-[#132544]/70`}>
                                        <td
                                          className={`sticky left-0 z-10 ${rowBg} border-r border-slate-200 dark:border-[#1c335a] py-1 px-2 align-middle`}
                                        >
                                          <div className="flex items-center justify-between gap-1">
                                            <div className="min-w-0">
                                              <div className="font-mono font-extrabold text-[11.5px] text-[#dc2626] dark:text-[#ff7878] truncate">
                                                {trip.vehicleRegNo || 'গাড়ি নেই'}
                                              </div>
                                              <div className="text-[9.5px] font-semibold text-slate-600 dark:text-slate-300 truncate">
                                                {trip.supervisor || trip.tripNo}
                                              </div>
                                            </div>
                                            <button
                                              type="button"
                                              onClick={() => handleToggleLiveTripExpand(trip)}
                                              title="আগে vs পরে বুকিং বিশ্লেষণ দেখুন"
                                              className={`px-1.5 py-0.5 rounded text-[9.5px] font-extrabold border shrink-0 cursor-pointer inline-flex items-center gap-0.5 ${
                                                isExpanded
                                                  ? 'bg-[#1d4ed8] text-white border-[#1e40af]'
                                                  : 'bg-slate-100 dark:bg-[#122548] text-slate-700 dark:text-[#5ceeff] border-slate-300 dark:border-[#2a4575]'
                                              }`}
                                            >
                                              <span>বুকিং</span>
                                              {isExpanded ? (
                                                <ChevronUp className="w-2.5 h-2.5" />
                                              ) : (
                                                <ChevronDown className="w-2.5 h-2.5" />
                                              )}
                                            </button>
                                          </div>
                                        </td>

                                        <td className="border-r border-slate-200 dark:border-[#1c335a] py-1 px-1.5 text-center align-middle whitespace-nowrap">
                                          <div className="font-mono font-extrabold text-[11px] text-[#15803d] dark:text-[#22ff66]">
                                            {formatTime12Hour(trip.departureTime)}
                                          </div>
                                          <div className="text-[9.5px] font-mono font-bold text-slate-500 dark:text-slate-400">
                                            {toBengaliDigits(tripLogs.length)}/{toBengaliDigits(routeCounters.length)} রেকর্ড
                                          </div>
                                        </td>

                                        {routeCounters.map((cnt, cIdx) => {
                                          const log = logByCounterId[cnt.id];
                                          const etaInfo = colEtas[cIdx];
                                          const estClock =
                                            etaInfo.minutes !== null
                                              ? addMinutesToClock12H(trip.departureTime, etaInfo.minutes)
                                              : null;
                                          const allowed = canRecordForCounter(cnt.id);

                                          return (
                                            <td
                                              key={cnt.id}
                                              className="border-r border-slate-200 dark:border-[#1c335a] p-0.5 align-middle text-center"
                                            >
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setNowModalTarget({
                                                    schedule: trip,
                                                    counter: cnt,
                                                    resolvedEtaMinutes: etaInfo.minutes,
                                                    isOriginCounter: cIdx === 0,
                                                  })
                                                }
                                                title={
                                                  log
                                                    ? `${cnt.name}: ${log.actualDepartureTime} (${log.recordedByName})`
                                                    : `${cnt.name} — ${allowed ? 'Now Time এন্ট্রি দিন' : 'বিস্তারিত দেখুন'}`
                                                }
                                                className={`w-full rounded-md px-1 py-1 text-center transition-colors cursor-pointer ${
                                                  log
                                                    ? log.status === 'delayed'
                                                      ? 'bg-amber-50 hover:bg-amber-100 border border-amber-300/80 dark:bg-amber-950/50 dark:border-amber-700/70'
                                                      : 'bg-emerald-50 hover:bg-emerald-100 border border-emerald-300/80 dark:bg-emerald-950/50 dark:border-emerald-700/70'
                                                    : allowed
                                                    ? 'hover:bg-sky-50 dark:hover:bg-[#173059] border border-transparent hover:border-sky-300 dark:hover:border-[#2a4575]'
                                                    : 'hover:bg-slate-100 dark:hover:bg-[#132544]'
                                                }`}
                                              >
                                                {log ? (
                                                  <>
                                                    <div
                                                      className={`font-mono font-extrabold text-[11px] leading-tight whitespace-nowrap ${
                                                        log.status === 'delayed'
                                                          ? 'text-amber-800 dark:text-amber-300'
                                                          : 'text-emerald-800 dark:text-[#22ff66]'
                                                      }`}
                                                    >
                                                      {log.actualDepartureTime}
                                                    </div>
                                                    <div className="text-[9px] font-semibold text-slate-600 dark:text-slate-300 truncate leading-tight mt-0.5">
                                                      {log.delayMinutes > 0
                                                        ? `+${toBengaliDigits(log.delayMinutes)}মি · `
                                                        : ''}
                                                      {log.recordedByName}
                                                    </div>
                                                  </>
                                                ) : (
                                                  <>
                                                    <div
                                                      className={`font-mono font-bold text-[10.5px] leading-tight whitespace-nowrap ${
                                                        estClock
                                                          ? 'text-slate-700 dark:text-slate-200'
                                                          : 'text-slate-400 dark:text-slate-500'
                                                      }`}
                                                    >
                                                      {estClock || 'ETA নেই'}
                                                    </div>
                                                    <div className="text-[9px] font-semibold text-slate-400 dark:text-slate-400 leading-tight mt-0.5">
                                                      {allowed ? '+ Now Time' : 'অপেক্ষমাণ'}
                                                    </div>
                                                  </>
                                                )}
                                              </button>
                                            </td>
                                          );
                                        })}

                                        {needsVirtualDestCol && (
                                          <td className="p-1 text-center align-middle bg-slate-50/60 dark:bg-[#0f203d]/60 whitespace-nowrap">
                                            <div className="font-mono font-bold text-[10.5px] text-slate-700 dark:text-slate-200">
                                              {virtualDestEtaMins !== null
                                                ? addMinutesToClock12H(trip.departureTime, virtualDestEtaMins)
                                                : '—'}
                                            </div>
                                            <div className="text-[9px] font-semibold text-slate-400">
                                              আনুমানিক পৌঁছানো
                                            </div>
                                          </td>
                                        )}
                                      </tr>

                                      {isExpanded && (
                                        <tr className="bg-[#f8fafc] dark:bg-[#091326]">
                                          <td
                                            colSpan={totalGridCols}
                                            className="px-2.5 py-2 border-t border-slate-200 dark:border-[#1c335a]"
                                          >
                                            {loadingBookingsForId === trip.id ? (
                                              <div className="text-[11px] font-bold text-[#1d4ed8] dark:text-[#5ceeff]">
                                                কাউন্টারের টিকেট ও বুকিং সময় বিশ্লেষণ লোড হচ্ছে...
                                              </div>
                                            ) : (
                                              <div className="flex flex-wrap items-center gap-1.5">
                                                <span className="text-[10.5px] font-extrabold text-slate-700 dark:text-slate-200 mr-1">
                                                  ছাড়ার আগে vs পরে বুকিং ({trip.vehicleRegNo}):
                                                </span>
                                                {routeCounters.map((cnt) => {
                                                  const stat = bookingStats?.[cnt.id];
                                                  return (
                                                    <div
                                                      key={cnt.id}
                                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-slate-200 dark:border-[#2a4575] bg-white dark:bg-[#0f1f3c] text-[10px]"
                                                    >
                                                      <span
                                                        className="w-2 h-2 rounded-full shrink-0"
                                                        style={{ backgroundColor: cnt.seatColor }}
                                                      />
                                                      <span className="font-bold text-slate-800 dark:text-white">
                                                        {cnt.name}:
                                                      </span>
                                                      <span className="font-mono font-bold text-emerald-700 dark:text-[#22ff66]">
                                                        আগে {toBengaliDigits(stat?.preDepartureSeats || 0)}
                                                      </span>
                                                      <span className="text-slate-400">/</span>
                                                      <span className="font-mono font-bold text-amber-700 dark:text-amber-300">
                                                        পরে {toBengaliDigits(stat?.postDepartureSeats || 0)}
                                                      </span>
                                                    </div>
                                                  );
                                                })}
                                              </div>
                                            )}
                                          </td>
                                        </tr>
                                      )}
                                    </React.Fragment>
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
              );
            })()
          )}
        </div>
      )}

      {/* TAB 2: Google Maps Route Directions & Counter ETA Planner */}
      {activeSubTab === 'google_route_eta' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="vms-tab-group p-1 rounded-xl flex items-center gap-1">
              {(['UP', 'DOWN'] as const).map((dir) => (
                <button
                  key={dir}
                  type="button"
                  onClick={() => setMapEtaDirection(dir)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-extrabold cursor-pointer ${
                    mapEtaDirection === dir ? 'vms-tab-selected' : 'vms-tab-idle'
                  }`}
                >
                  {dir === 'UP' ? 'আপ রুট কাউন্টার (UP)' : 'ডাউন রুট কাউন্টার (DOWN)'}
                </button>
              ))}
            </div>
            {onNavigateTo && (
              <button
                type="button"
                onClick={() => onNavigateTo('counters')}
                className="vms-bevel-btn px-3 py-1.5 rounded-xl text-xs font-extrabold text-[#1d4ed8] dark:text-[#5ceeff] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>কাউন্টার GPS পিন যোগ/এডিট করুন</span>
              </button>
            )}
          </div>

          <GoogleRouteEtaPlanner
            counters={counters}
            routes={routes}
            direction={mapEtaDirection}
            canManage={canManageTrips}
            onSavedCounters={(updatedCounters) => {
              setCounters(updatedCounters);
              showToast('success', 'গুগোল ম্যাপস রুট অনুযায়ী কাউন্টারের আনুমানিক সময় সেভ হয়েছে!');
            }}
            onSavedRouteDistance={(updatedRoute) => {
              setRoutes((prev) =>
                prev.map((r) => (r.id === updatedRoute.id ? updatedRoute : r))
              );
            }}
          />
        </div>
      )}

      {/* TAB 3: Schedules Sub-tab Loading & Empty & List */}
      {activeSubTab === 'schedules' && (
        <>
          {loading && schedules.length === 0 && (
            <div className="space-y-2.5">
              {[1, 2, 3].map((k) => (
                <div key={k} className="vms-bevel-card rounded-2xl p-4 animate-pulse space-y-2">
                  <div className="h-4 w-48 bg-slate-200 dark:bg-slate-700 rounded" />
                  <div className="h-3 w-72 bg-slate-200 dark:bg-slate-700 rounded" />
                </div>
              ))}
            </div>
          )}

          {!loading && filteredSchedules.length === 0 && (
            <div className="vms-seatplan-route-card rounded-2xl p-6 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl vms-bevel-btn mx-auto flex items-center justify-center">
                <Clock className="w-6 h-6 text-[#1d4ed8] dark:text-[#00f0ff]" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  এখনো কোনো রুটের সময়সূচি তৈরি করা হয়নি
                </h3>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-300 mt-1">
                  বিদ্যমান রুট ও ট্রিপ চার্ট থেকে এক ক্লিকে সময়সূচি ও স্টপেজ টাইমলাইন তৈরি করতে পারেন।
                </p>
              </div>
              {canManageTrips && (
                <div className="flex items-center justify-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={handleSeedFromRoutes}
                    disabled={seeding}
                    className="vms-bevel-btn px-4 py-2 rounded-xl text-xs font-extrabold text-emerald-700 dark:text-[#22ff66] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4" />
                    রুট থেকে অটো-যুক্ত করুন
                  </button>
                  <button
                    type="button"
                    onClick={openCreateModal}
                    className="px-4 py-2 rounded-xl bg-[#15803d] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    ম্যানুয়াল সময়সূচি যোগ করুন
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Time Schedule Route Drawers List */}
          {(() => {
            const schedRouteGroupsMap = new Map<
              string,
              {
                key: string;
                direction: 'UP' | 'DOWN';
                routeName: string;
                routeNumber: number;
                items: RouteTimeSchedule[];
              }
            >();
            filteredSchedules.forEach((item) => {
              const matchedR = routes.find((r) => r.id === item.routeId || r.name === item.routeName);
              const routeNum = matchedR?.routeNumber || 999;
              const key = `${item.direction}__${item.routeName}`;
              if (!schedRouteGroupsMap.has(key)) {
                schedRouteGroupsMap.set(key, {
                  key,
                  direction: item.direction,
                  routeName: item.routeName,
                  routeNumber: routeNum,
                  items: [],
                });
              }
              schedRouteGroupsMap.get(key)!.items.push(item);
            });
            const schedRouteGroups = Array.from(schedRouteGroupsMap.values()).sort((a, b) => {
              if (a.direction !== b.direction) return a.direction === 'UP' ? -1 : 1;
              if (a.routeNumber !== b.routeNumber) return a.routeNumber - b.routeNumber;
              return a.routeName.localeCompare(b.routeName, 'bn');
            });

            return (
              <div className="space-y-2">
                {schedRouteGroups.length > 0 && (
                  <div className="flex items-center justify-between gap-2 px-1">
                    <span className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300">
                      রুট ভিত্তিক সময়সূচি ড্রয়ার ({toBengaliDigits(schedRouteGroups.length)}টি রুট)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const next: Record<string, boolean> = {};
                          schedRouteGroups.forEach((g) => { next[g.key] = true; });
                          setExpandedScheduleRouteDrawers(next);
                        }}
                        className="px-2 py-0.5 vms-bevel-btn rounded text-[10.5px] font-bold text-[#1e3a8a] dark:text-[#5ceeff] whitespace-nowrap cursor-pointer"
                      >
                        সব খুলুন
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const next: Record<string, boolean> = {};
                          schedRouteGroups.forEach((g) => { next[g.key] = false; });
                          setExpandedScheduleRouteDrawers(next);
                        }}
                        className="px-2 py-0.5 vms-bevel-btn rounded text-[10.5px] font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap cursor-pointer"
                      >
                        সব বন্ধ করুন
                      </button>
                    </div>
                  </div>
                )}

                {schedRouteGroups.map((group, gIdx) => {
                  const isRouteOpen = expandedScheduleRouteDrawers[group.key] ?? (gIdx === 0);
                  return (
                    <div key={group.key} className="vms-seatplan-route-card rounded-xl overflow-hidden">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedScheduleRouteDrawers((prev) => ({
                            ...prev,
                            [group.key]: !(prev[group.key] ?? (gIdx === 0)),
                          }))
                        }
                        aria-expanded={isRouteOpen}
                        className={`no-bevel w-full vms-seatplan-route-header cursor-pointer ${
                          !isRouteOpen ? '!border-b-0' : ''
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          <span className="w-5 h-5 rounded vms-seatplan-block flex items-center justify-center shrink-0 text-slate-800 dark:text-white">
                            {isRouteOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                          </span>
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-black vms-seatplan-block text-slate-900 dark:text-white shrink-0 whitespace-nowrap">
                            {group.direction === 'UP' ? 'আপ' : 'ডাউন'}
                            {group.routeNumber < 999 ? ` · ${toBengaliDigits(group.routeNumber)} নং` : ''}
                          </span>
                          <span className="font-extrabold text-xs truncate text-slate-900 dark:text-white">
                            {stripRouteNumberPrefix(group.routeName)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
                          <span className="px-2 py-0.5 rounded vms-seatplan-block text-[10.5px] font-bold">
                            {toBengaliDigits(group.items.length)}টি সময়সূচি
                          </span>
                          <span className="px-2 py-0.5 rounded vms-seatplan-btn text-[10px] font-extrabold">
                            {isRouteOpen ? 'বন্ধ' : 'খুলুন'}
                          </span>
                        </div>
                      </button>

                      {isRouteOpen && (
                        <div className="p-2 space-y-2">
                          {group.items.map((item) => {
          const isExpanded = Boolean(expandedIds[item.id]);
          const baseMins = parseTimeToMinutes(item.departureTime);
          const delay = item.status === 'delayed' ? item.delayMinutes || 0 : 0;
          const plannedArrival =
            baseMins !== null
              ? formatMinutesTo12H(baseMins + (item.totalDurationMinutes || 0))
              : '--';
          const liveDeparture =
            baseMins !== null && delay > 0
              ? formatMinutesTo12H(baseMins + delay)
              : item.departureTime;
          const liveArrival =
            baseMins !== null && delay > 0
              ? formatMinutesTo12H(baseMins + (item.totalDurationMinutes || 0) + delay)
              : plannedArrival;

          return (
            <div key={item.id} className="vms-seatplan-route-card rounded-2xl overflow-hidden">
              {/* Row Summary Header */}
              <div className="p-3 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`px-2 py-0.5 rounded-lg text-[10.5px] font-extrabold border whitespace-nowrap ${
                        item.direction === 'UP'
                          ? 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-[#00f0ff] dark:border-sky-700/60'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-[#22ff66] dark:border-emerald-700/60'
                      }`}
                    >
                      {item.direction === 'UP' ? 'আপ (UP)' : 'ডাউন (DOWN)'}
                    </span>
                    <span className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                      {item.routeName}
                    </span>
                    {item.coachLabel && (
                      <span className="text-[11px] font-bold text-slate-500 dark:text-slate-300">
                        · {item.coachLabel}
                      </span>
                    )}
                    {item.vehicleRegNo && (
                      <span className="text-[11px] font-mono font-bold text-[#1d4ed8] dark:text-[#5ceeff]">
                        · {item.vehicleRegNo}
                      </span>
                    )}
                    {renderStatusChip(item)}
                  </div>

                  {/* Metadata line with tabular-nums */}
                  <div className="flex items-center gap-2.5 flex-wrap text-xs font-bold text-slate-700 dark:text-slate-200">
                    <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                      ছাড়ার সময়:{' '}
                      <span className={delay > 0 ? 'line-through text-slate-400 mr-1' : ''}>
                        {item.departureTime}
                      </span>
                      {delay > 0 && (
                        <span className="text-amber-700 dark:text-amber-300">{liveDeparture}</span>
                      )}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="font-mono tabular-nums">
                      পৌঁছানোর সম্ভাব্য সময়: {liveArrival}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span>মোট সময়: {formatDurationBn(item.totalDurationMinutes)}</span>
                    <span className="text-slate-400">·</span>
                    <span>স্টপেজ: {toBengaliDigits(item.stoppages?.length || 0)}টি</span>
                  </div>

                  {item.delayReason && (item.status === 'delayed' || item.delayMinutes > 0) && (
                    <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                      বিলম্বের কারণ: {item.delayReason}
                    </div>
                  )}
                </div>

                {/* Action Controls */}
                <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                    }
                    className="vms-bevel-btn min-h-[36px] px-2.5 py-1.5 rounded-xl text-xs font-extrabold text-[#1d4ed8] dark:text-[#5ceeff] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    স্টপেজ টাইমলাইন
                    {isExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>

                  {canManageTrips && (
                    <>
                      <button
                        type="button"
                        onClick={() => openDelayEditor(item)}
                        className="vms-bevel-btn min-h-[36px] px-2.5 py-1.5 rounded-xl text-xs font-extrabold text-amber-700 dark:text-amber-300 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        বিলম্ব / আপডেট
                      </button>

                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        className="vms-bevel-btn min-h-[36px] px-2.5 py-1.5 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        এডিট
                      </button>

                      {canDeleteTrips && (
                        confirmDeleteId === item.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleDeleteSchedule(item.id)}
                              className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-extrabold whitespace-nowrap cursor-pointer"
                            >
                              নিশ্চিত মুছুন
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="vms-bevel-btn min-h-[36px] px-2 py-1.5 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                            >
                              বাতিল
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(item.id)}
                            className="vms-bevel-btn min-h-[36px] px-2 py-1.5 rounded-xl text-xs font-bold text-rose-600 dark:text-rose-400 inline-flex items-center whitespace-nowrap shrink-0 cursor-pointer"
                            title="মুছুন"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Inline Live Delay Editor + Notify Group */}
              {canManageTrips && delayEditId === item.id && (
                <div className="px-3 pb-3 pt-2 border-t border-slate-200/80 dark:border-[#1c335a] bg-amber-50/40 dark:bg-[#0d1c36]/70 flex flex-col lg:flex-row lg:items-center gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
                      বিলম্ব (মি.):
                    </span>
                    {[0, 10, 20, 30, 45].map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => setDelayInputMinutes(mins)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold font-mono tabular-nums cursor-pointer ${
                          delayInputMinutes === mins ? 'vms-tab-selected' : 'vms-tab-idle'
                        }`}
                      >
                        {mins === 0 ? 'সময়মত (0)' : `+${toBengaliDigits(mins)}`}
                      </button>
                    ))}
                    <input
                      type="number"
                      min={0}
                      max={360}
                      value={delayInputMinutes}
                      onChange={(e) => setDelayInputMinutes(Math.max(0, Number(e.target.value) || 0))}
                      className="w-16 h-8 px-2 rounded-lg border border-slate-300 dark:border-[#2a4575] bg-white dark:bg-[#091326] text-xs font-mono tabular-nums font-bold text-slate-900 dark:text-white"
                    />
                  </div>

                  <input
                    type="text"
                    value={delayInputReason}
                    onChange={(e) => setDelayInputReason(e.target.value)}
                    placeholder="কারণ লিখুন (যেমন: রাস্তায় জ্যাম / ফেরি বিলম্ব)..."
                    className="flex-1 h-8 px-2.5 rounded-lg border border-slate-300 dark:border-[#2a4575] bg-white dark:bg-[#091326] text-xs font-semibold text-slate-900 dark:text-white min-w-0"
                  />

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={delaySaving}
                      onClick={() => handleSaveLiveDelay(item, false)}
                      className="vms-bevel-btn min-h-[34px] px-3 py-1 rounded-lg text-xs font-extrabold text-slate-800 dark:text-white inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-60"
                    >
                      <Save className="w-3.5 h-3.5" />
                      সেভ
                    </button>
                    <button
                      type="button"
                      disabled={delaySaving}
                      onClick={() => handleSaveLiveDelay(item, true)}
                      className="min-h-[34px] px-3 py-1 rounded-lg bg-[#1d4ed8] hover:bg-[#1e40af] text-white text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
                    >
                      <Send className="w-3.5 h-3.5" />
                      গ্রুপে জানিয়ে দিন
                    </button>
                  </div>
                </div>
              )}

              {/* Expandable Stoppage Timeline Table */}
              {isExpanded && (
                <div className="border-t border-slate-200/80 dark:border-[#1c335a] overflow-x-auto">
                  {(!item.stoppages || item.stoppages.length === 0) ? (
                    <div className="p-3 text-xs font-semibold text-slate-500 dark:text-slate-400">
                      এই সময়সূচিতে কোনো মধ্যবর্তী স্টপেজ যুক্ত করা হয়নি।
                    </div>
                  ) : (
                    <table className="w-full text-left border-collapse min-w-[540px]">
                      <thead>
                        <tr className="vms-bevel-header text-[11px] font-extrabold uppercase tracking-wide">
                          <th className="py-2 px-3 w-10">#</th>
                          <th className="py-2 px-3">স্টপেজের নাম</th>
                          <th className="py-2 px-3">অতিক্রান্ত (+মি.)</th>
                          <th className="py-2 px-3">বিরতি</th>
                          <th className="py-2 px-3">নির্ধারিত সময়</th>
                          <th className="py-2 px-3">লাইভ সম্ভাব্য সময় (ETA)</th>
                          <th className="py-2 px-3">মন্তব্য</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/70 dark:divide-[#1c335a] text-xs">
                        {item.stoppages.map((stop, sIdx) => {
                          const plannedMins =
                            baseMins !== null ? baseMins + stop.offsetMinutes : null;
                          const etaMins =
                            plannedMins !== null ? plannedMins + delay : null;
                          return (
                            <tr
                              key={stop.id || sIdx}
                              className="h-9 hover:bg-slate-50/80 dark:hover:bg-[#132544]/70"
                            >
                              <td className="px-3 font-mono tabular-nums font-bold text-slate-500 dark:text-slate-400">
                                {toBengaliDigits(sIdx + 1)}
                              </td>
                              <td className="px-3 font-extrabold text-slate-900 dark:text-white">
                                {stop.stopName}
                              </td>
                              <td className="px-3 font-mono tabular-nums font-semibold text-slate-600 dark:text-slate-300">
                                +{toBengaliDigits(stop.offsetMinutes)} মি.
                              </td>
                              <td className="px-3 font-mono tabular-nums font-semibold text-slate-600 dark:text-slate-300">
                                {stop.haltMinutes > 0
                                  ? `${toBengaliDigits(stop.haltMinutes)} মি.`
                                  : '—'}
                              </td>
                              <td className="px-3 font-mono tabular-nums font-bold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                                {plannedMins !== null ? formatMinutesTo12H(plannedMins) : '--'}
                              </td>
                              <td className="px-3 font-mono tabular-nums font-extrabold whitespace-nowrap">
                                {etaMins !== null ? (
                                  <span
                                    className={
                                      delay > 0
                                        ? 'text-amber-700 dark:text-amber-300'
                                        : 'text-emerald-700 dark:text-[#22ff66]'
                                    }
                                  >
                                    {formatMinutesTo12H(etaMins)}
                                  </span>
                                ) : (
                                  '--'
                                )}
                              </td>
                              <td className="px-3 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                {stop.notes || '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    )}
  </div>
);
})}
</div>
          );
        })()}
        </>
      )}

      {/* Counter Departure Now Time Modal */}
      {nowModalTarget && (
        <CounterDepartureNowModal
          isOpen={Boolean(nowModalTarget)}
          schedule={nowModalTarget.schedule}
          counter={nowModalTarget.counter}
          resolvedEtaMinutes={nowModalTarget.resolvedEtaMinutes}
          isOriginCounter={nowModalTarget.isOriginCounter}
          existingLog={liveLogs.find(
            (l) =>
              l.scheduleId === nowModalTarget.schedule.id &&
              l.counterId === nowModalTarget.counter.id
          )}
          bookingStat={(() => {
            const trip = nowModalTarget.schedule;
            const tripLogs = liveLogs.filter((l) => l.scheduleId === trip.id);
            const tripBookings = bookingsByScheduleId[trip.id] || [];
            const matchedRoute =
              routes.find((r) => r.id === trip.routeId || r.name === trip.routeName) || null;
            const physical = counters.filter(
              (c) => c.status === 'active' && c.counterType !== 'road_booking'
            );
            const ordered = matchedRoute
              ? buildRouteCounterPlan(matchedRoute, physical, routes).orderedCounters
              : [];
            const listForStats = ordered.some((c) => c.id === nowModalTarget.counter.id)
              ? ordered
              : [nowModalTarget.counter];
            const statsMap = computeCounterBookingTimingStats(
              trip,
              listForStats,
              tripBookings,
              tripLogs,
              matchedRoute
            );
            return statsMap[nowModalTarget.counter.id];
          })()}
          canRecord={canRecordForCounter(nowModalTarget.counter.id)}
          canDelete={canDeleteTrips}
          onClose={() => setNowModalTarget(null)}
          onSaved={(savedLog) => {
            setLiveLogs((prev) => {
              const filtered = prev.filter((l) => l.id !== savedLog.id);
              return [...filtered, savedLog];
            });
            showToast(
              'success',
              `${savedLog.counterName} — ছাড়ার সময় ${savedLog.actualDepartureTime} সংরক্ষিত হয়েছে!`
            );
          }}
          onDeleted={(logId) => {
            setLiveLogs((prev) => prev.filter((l) => l.id !== logId));
            showToast('success', 'কাউন্টার ছাড়ার লগ মুছে ফেলা হয়েছে।');
          }}
        />
      )}

      {/* Add / Edit Route Time Schedule Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4">
          <div className="w-full max-w-2xl max-h-[92dvh] flex flex-col bg-white dark:bg-[#0f1d36] rounded-2xl border border-slate-300 dark:border-[#2a4575] shadow-2xl overflow-hidden">
            <div className="vms-bevel-header flex items-center justify-between px-4 py-3 shrink-0">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#1d4ed8] dark:text-[#00f0ff]" />
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {editingScheduleId ? 'রুট সময়সূচি সম্পাদনা' : 'নতুন রুট ও স্টপেজ সময়সূচি'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 text-slate-600 dark:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveForm} className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-extrabold text-slate-700 dark:text-slate-200 mb-1">
                    রুট নির্বাচন করুন
                  </label>
                  <select
                    value={formRouteId}
                    onChange={(e) => handleRouteSelectChange(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-xl border border-slate-300 dark:border-[#2a4575] bg-white dark:bg-[#091326] text-xs font-bold text-slate-900 dark:text-white"
                  >
                    <option value="custom">কাস্টম রুট লিখুন</option>
                    {routes.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.direction === 'DOWN' ? 'ডাউন' : 'আপ'})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-extrabold text-slate-700 dark:text-slate-200 mb-1">
                    রুটের নাম *
                  </label>
                  <input
                    type="text"
                    required
                    value={formRouteName}
                    onChange={(e) => setFormRouteName(e.target.value)}
                    placeholder="যেমন: মাদারীপুর - গুলিস্তান"
                    className="w-full h-9 px-2.5 rounded-xl border border-slate-300 dark:border-[#2a4575] bg-white dark:bg-[#091326] text-xs font-bold text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-extrabold text-slate-700 dark:text-slate-200 mb-1">
                    দিক (UP / DOWN)
                  </label>
                  <select
                    value={formDirection}
                    onChange={(e) =>
                      setFormDirection(e.target.value === 'DOWN' ? 'DOWN' : 'UP')
                    }
                    className="w-full h-9 px-2.5 rounded-xl border border-slate-300 dark:border-[#2a4575] bg-white dark:bg-[#091326] text-xs font-bold text-slate-900 dark:text-white"
                  >
                    <option value="UP">আপ ট্রিপ (UP)</option>
                    <option value="DOWN">ডাউন ট্রিপ (DOWN)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-extrabold text-slate-700 dark:text-slate-200 mb-1">
                    ছাড়ার সময় (যেমন: 07:30 AM) *
                  </label>
                  <input
                    type="text"
                    required
                    value={formDepartureTime}
                    onChange={(e) => setFormDepartureTime(e.target.value)}
                    placeholder="07:30 AM"
                    className="w-full h-9 px-2.5 rounded-xl border border-slate-300 dark:border-[#2a4575] bg-white dark:bg-[#091326] text-xs font-mono font-bold text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-extrabold text-slate-700 dark:text-slate-200 mb-1">
                    ট্রিপ / কোচ লেবেল
                  </label>
                  <input
                    type="text"
                    value={formCoachLabel}
                    onChange={(e) => setFormCoachLabel(e.target.value)}
                    placeholder="যেমন: সকাল-০১ / নাইট কোচ"
                    className="w-full h-9 px-2.5 rounded-xl border border-slate-300 dark:border-[#2a4575] bg-white dark:bg-[#091326] text-xs font-bold text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-extrabold text-slate-700 dark:text-slate-200 mb-1">
                    গাড়ি নাম্বার (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    list="vms-time-vehicles"
                    value={formVehicleRegNo}
                    onChange={(e) => setFormVehicleRegNo(e.target.value)}
                    placeholder="গাড়ি নির্বাচন বা লিখুন"
                    className="w-full h-9 px-2.5 rounded-xl border border-slate-300 dark:border-[#2a4575] bg-white dark:bg-[#091326] text-xs font-mono font-bold text-slate-900 dark:text-white"
                  />
                  <datalist id="vms-time-vehicles">
                    {vehicles.map((v) => (
                      <option key={v.id} value={v.regNo} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-[11px] font-extrabold text-slate-700 dark:text-slate-200 mb-1">
                    মোট যাত্রার সময় (মিনিট)
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={1440}
                    value={formTotalDuration}
                    onChange={(e) => setFormTotalDuration(Math.max(10, Number(e.target.value) || 60))}
                    className="w-full h-9 px-2.5 rounded-xl border border-slate-300 dark:border-[#2a4575] bg-white dark:bg-[#091326] text-xs font-mono tabular-nums font-bold text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-extrabold text-slate-700 dark:text-slate-200 mb-1">
                    বর্তমান অবস্থা
                  </label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as RouteTimeStatus)}
                    className="w-full h-9 px-2.5 rounded-xl border border-slate-300 dark:border-[#2a4575] bg-white dark:bg-[#091326] text-xs font-bold text-slate-900 dark:text-white"
                  >
                    <option value="on_time">সময়মত</option>
                    <option value="delayed">বিলম্বিত</option>
                    <option value="cancelled">বাতিল</option>
                  </select>
                </div>
              </div>

              {formStatus === 'delayed' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50">
                  <div>
                    <label className="block text-[11px] font-extrabold text-amber-800 dark:text-amber-300 mb-1">
                      বিলম্ব (মিনিট)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={360}
                      value={formDelayMinutes}
                      onChange={(e) =>
                        setFormDelayMinutes(Math.max(0, Number(e.target.value) || 0))
                      }
                      className="w-full h-9 px-2.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-[#091326] text-xs font-mono font-bold text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-extrabold text-amber-800 dark:text-amber-300 mb-1">
                      বিলম্বের কারণ
                    </label>
                    <input
                      type="text"
                      value={formDelayReason}
                      onChange={(e) => setFormDelayReason(e.target.value)}
                      placeholder="রাস্তায় যানজট / যান্ত্রিক ত্রুটি"
                      className="w-full h-9 px-2.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-[#091326] text-xs font-bold text-slate-900 dark:text-white"
                    />
                  </div>
                </div>
              )}

              {/* Stoppage Timeline Builder */}
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-slate-800 dark:text-white">
                    স্টপেজ টাইমলাইন তালিকা ({toBengaliDigits(formStoppages.length)}টি স্টপেজ)
                  </span>
                  <button
                    type="button"
                    onClick={addModalStopRow}
                    className="px-2.5 py-1.5 rounded-lg bg-[#1d4ed8] text-white text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    স্টপেজ যোগ
                  </button>
                </div>

                <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                  {formStoppages.map((stop, idx) => {
                    const baseMins = parseTimeToMinutes(formDepartureTime);
                    const previewTime =
                      baseMins !== null
                        ? formatMinutesTo12H(baseMins + (Number(stop.offsetMinutes) || 0))
                        : '--';
                    return (
                      <div
                        key={stop.id}
                        className="p-2 rounded-xl border border-slate-200 dark:border-[#2a4575] bg-slate-50/70 dark:bg-[#132544]/60 grid grid-cols-12 gap-1.5 items-center"
                      >
                        <div className="col-span-12 sm:col-span-5">
                          <input
                            type="text"
                            value={stop.stopName}
                            onChange={(e) => {
                              const val = e.target.value;
                              setFormStoppages((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, stopName: val } : r))
                              );
                            }}
                            placeholder={`স্টপেজ #${idx + 1}`}
                            className="w-full h-8 px-2 rounded-lg border border-slate-300 dark:border-[#2a4575] bg-white dark:bg-[#091326] text-xs font-bold text-slate-900 dark:text-white"
                          />
                        </div>
                        <div className="col-span-4 sm:col-span-2">
                          <input
                            type="number"
                            min={0}
                            title="ছাড়ার পর মিনিট"
                            value={stop.offsetMinutes}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value) || 0);
                              setFormStoppages((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, offsetMinutes: val } : r))
                              );
                            }}
                            className="w-full h-8 px-2 rounded-lg border border-slate-300 dark:border-[#2a4575] bg-white dark:bg-[#091326] text-xs font-mono tabular-nums font-bold text-slate-900 dark:text-white"
                          />
                        </div>
                        <div className="col-span-4 sm:col-span-2">
                          <input
                            type="number"
                            min={0}
                            title="বিরতি (মিনিট)"
                            value={stop.haltMinutes}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value) || 0);
                              setFormStoppages((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, haltMinutes: val } : r))
                              );
                            }}
                            className="w-full h-8 px-2 rounded-lg border border-slate-300 dark:border-[#2a4575] bg-white dark:bg-[#091326] text-xs font-mono tabular-nums font-bold text-slate-900 dark:text-white"
                          />
                        </div>
                        <div className="col-span-4 sm:col-span-3 flex items-center justify-end gap-1">
                          <span className="text-[10.5px] font-mono tabular-nums font-extrabold text-[#1d4ed8] dark:text-[#5ceeff] mr-1">
                            {previewTime}
                          </span>
                          <button
                            type="button"
                            onClick={() => moveModalStopRow(idx, -1)}
                            disabled={idx === 0}
                            className="p-1 rounded bg-white dark:bg-[#091326] border border-slate-200 dark:border-[#2a4575] disabled:opacity-40 cursor-pointer"
                            title="উপরে নিন"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveModalStopRow(idx, 1)}
                            disabled={idx === formStoppages.length - 1}
                            className="p-1 rounded bg-white dark:bg-[#091326] border border-slate-200 dark:border-[#2a4575] disabled:opacity-40 cursor-pointer"
                            title="নিচে নিন"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setFormStoppages((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="p-1 rounded text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                            title="মুছুন"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200 dark:border-[#1c335a] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="vms-bevel-btn px-4 py-2 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={savingForm}
                  className="px-4 py-2 rounded-xl bg-[#15803d] hover:bg-[#166534] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-4 h-4" />
                  {savingForm ? 'সেভ হচ্ছে...' : 'সময়সূচি সেভ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
