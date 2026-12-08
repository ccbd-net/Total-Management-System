import type {
  Booking,
  Counter,
  CounterBookingTimingStat,
  CounterDepartureLog,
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
  logs: CounterDepartureLog[]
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

  for (const counter of counters) {
    const log = logByCounter[counter.id];
    const estMins = Number(counter.estimatedMinutesFromOrigin || 0);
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
