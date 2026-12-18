import type {
  Booking,
  Counter,
  CounterBookingTimingStat,
  CounterDepartureLog,
  RouteItem,
  Schedule,
} from '../types/index.ts';

export function getTodayDhakaDateKey(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function getDhakaDateKeyFromIso(iso: string): string {
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  } catch {
    return '';
  }
}

export function getNowDhakaTime12H(): string {
  try {
    return new Date().toLocaleTimeString('en-US', {
      timeZone: 'Asia/Dhaka',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return '12:00 PM';
  }
}

export function parseClock12HToMinutes(raw: string): number | null {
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

export function formatMinutesToClock12H(totalMinutes: number): string {
  const norm = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h24 = Math.floor(norm / 60);
  const mins = norm % 60;
  const meridiem = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${String(mins).padStart(2, '0')} ${meridiem}`;
}

export function addMinutesToClock12H(baseTime: string, addMinutes: number): string {
  const baseMins = parseClock12HToMinutes(baseTime);
  if (baseMins === null) return baseTime;
  return formatMinutesToClock12H(baseMins + (Number(addMinutes) || 0));
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function hasValidGps(c?: Counter | null): boolean {
  if (!c) return false;
  const lat = Number(c.lat);
  const lng = Number(c.lng);
  return (
    c.lat !== undefined &&
    c.lat !== null &&
    c.lng !== undefined &&
    c.lng !== null &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    !(lat === 0 && lng === 0) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export interface ResolvedCounterEta {
  minutes: number | null;
  isOrigin: boolean;
  source: 'origin' | 'saved' | 'gps_estimate' | 'route_estimate' | 'unset';
}

/**
 * Resolves ETA minutes from origin strictly:
 * - Only index 0 is treated as "মূল পয়েন্ট" (0 minutes).
 * - Non-origin counters with missing/zero saved ETA fall back to GPS Haversine estimate or route distance
 *   when available, or return `minutes: null` ('ETA সেট নেই') instead of showing 0 / মূল পয়েন্ট.
 */
export function resolveCounterEtaInfo(
  counter: Counter,
  index: number,
  orderedCounters: Counter[],
  matchedRoute?: RouteItem | null
): ResolvedCounterEta {
  if (index === 0) {
    return { minutes: 0, isOrigin: true, source: 'origin' };
  }

  const savedMins = Number(counter.estimatedMinutesFromOrigin);
  if (Number.isFinite(savedMins) && savedMins > 0) {
    return { minutes: Math.round(savedMins), isOrigin: false, source: 'saved' };
  }

  const origin = orderedCounters[0];
  if (origin && hasValidGps(origin) && hasValidGps(counter)) {
    const straightKm = haversineDistanceKm(
      Number(origin.lat),
      Number(origin.lng),
      Number(counter.lat),
      Number(counter.lng)
    );
    const roadKm = straightKm * 1.25;
    if (roadKm >= 0.4) {
      return {
        minutes: Math.max(2, Math.round((roadKm / 42) * 60)),
        isOrigin: false,
        source: 'gps_estimate',
      };
    }
  }

  if (
    orderedCounters.length > 1 &&
    index === orderedCounters.length - 1 &&
    matchedRoute?.distanceKm &&
    matchedRoute.distanceKm > 0
  ) {
    return {
      minutes: Math.max(10, Math.round((matchedRoute.distanceKm / 42) * 60)),
      isOrigin: false,
      source: 'route_estimate',
    };
  }

  return { minutes: null, isOrigin: false, source: 'unset' };
}

/**
 * Converts a YYYY-MM-DD calendar date and 12-hour Dhaka clock string (e.g. "07:35 AM")
 * into an ISO-8601 instant (+06:00 -> UTC ISO) for strict chronological comparison
 * with booking timestamps (`booking.bookedAt`).
 */
export function toDhakaIsoFromDateAndClock(dateYmd: string, clock12H: string): string {
  const mins = parseClock12HToMinutes(clock12H);
  if (!dateYmd || !/^\d{4}-\d{2}-\d{2}$/.test(dateYmd) || mins === null) {
    return new Date().toISOString();
  }
  const h24 = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  const hh = String(h24).padStart(2, '0');
  const mm = String(m).padStart(2, '0');
  const d = new Date(`${dateYmd}T${hh}:${mm}:00+06:00`);
  if (isNaN(d.getTime())) return new Date().toISOString();
  return d.toISOString();
}

/**
 * Smart Booking-Window Reconciliation:
 * Separates seats booked BEFORE a bus departed from a counter (advance counter booking)
 * vs. seats booked AFTER the recorded Now Time (or estimated ETA fallback) so late rear-counter
 * bookings never distort bus departure records.
 */
export function computeCounterBookingTimingStats(
  schedule: Schedule,
  counters: Counter[],
  bookings: Booking[],
  logs: CounterDepartureLog[],
  matchedRoute?: RouteItem | null
): Record<string, CounterBookingTimingStat> {
  const result: Record<string, CounterBookingTimingStat> = {};
  const logByCounter: Record<string, CounterDepartureLog> = {};
  for (const l of logs) {
    if (l.scheduleId === schedule.id) {
      logByCounter[l.counterId] = l;
    }
  }

  const activeBookings = bookings.filter(
    (b) => b.scheduleId === schedule.id && b.status !== 'cancelled'
  );

  for (let idx = 0; idx < counters.length; idx++) {
    const counter = counters[idx];
    const log = logByCounter[counter.id];
    const resolved = resolveCounterEtaInfo(counter, idx, counters, matchedRoute);
    const estMins = resolved.minutes ?? 0;
    const estClock = addMinutesToClock12H(schedule.departureTime, estMins);
    const referenceTimeText = log?.actualDepartureTime || estClock;
    const referenceIso =
      log?.actualDepartureIso || toDhakaIsoFromDateAndClock(schedule.date, estClock);
    const refMs = Date.parse(referenceIso);

    let preDepartureTickets = 0;
    let preDepartureSeats = 0;
    let postDepartureTickets = 0;
    let postDepartureSeats = 0;

    for (const bk of activeBookings) {
      if (bk.counterId !== counter.id) continue;
      const seatsCount = Number(bk.totalSeats || bk.seatNumbers?.length || 0);
      const bookedMs = Date.parse(bk.bookedAt);
      if (!isNaN(refMs) && !isNaN(bookedMs) && bookedMs > refMs) {
        postDepartureTickets += 1;
        postDepartureSeats += seatsCount;
      } else {
        preDepartureTickets += 1;
        preDepartureSeats += seatsCount;
      }
    }

    result[counter.id] = {
      counterId: counter.id,
      preDepartureTickets,
      preDepartureSeats,
      postDepartureTickets,
      postDepartureSeats,
      referenceSource: log?.actualDepartureIso ? 'actual_now_time' : 'estimated_eta',
      referenceTimeText,
    };
  }

  return result;
}

