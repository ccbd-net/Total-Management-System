import type { Schedule } from '../types/index.ts';
import { getTodayDhakaDate, toBengaliDigits } from './formatters.ts';

const BN_TO_EN_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

export function toEnglishDigits(str: string): string {
  return str.replace(/[০-৯]/g, (d) => BN_TO_EN_DIGITS[d] ?? d);
}

/**
 * Extracts a numeric route number from route names such as:
 * "রুট নং -১ - মাদারীপুর - গুলিস্তান", "রুট নং-২", "1 নং রুট", "Route 3", "৩. ..."
 * Returns Infinity if no number is found so numbered routes sort first (1, 2, 3...).
 */
export function extractRouteNumber(routeName?: string): number {
  if (!routeName) return Number.MAX_SAFE_INTEGER;
  const normalized = toEnglishDigits(routeName.trim());

  // 1. Explicit patterns like "রুট নং -1", "রুট নং 2", "রুট-3", "route no 4", "route 5", "1 নং"
  const explicitPatterns = [
    /(?:রুট\s*(?:নং|নম্বর|no\.?)?\s*[-:.#]?\s*)(\d+)/i,
    /(\d+)\s*(?:নং|নম্বর)\s*রুট/i,
    /(?:route\s*(?:no\.?|#)?\s*[-:.]?\s*)(\d+)/i,
    /^(\d+)\s*[-.):]/,
  ];

  for (const pat of explicitPatterns) {
    const m = normalized.match(pat);
    if (m && m[1]) {
      const num = parseInt(m[1], 10);
      if (!isNaN(num)) return num;
    }
  }

  // 2. Fallback: first standalone number anywhere in the route name
  const anyNum = normalized.match(/\b(\d+)\b/);
  if (anyNum && anyNum[1]) {
    const num = parseInt(anyNum[1], 10);
    if (!isNaN(num)) return num;
  }

  return Number.MAX_SAFE_INTEGER;
}

/**
 * Converts 12-hour/24-hour time string (e.g. "04:30 AM", "08:00 PM") to minutes since midnight.
 */
export function parseDepartureTimeToMinutes(timeStr?: string): number {
  if (!timeStr) return 0;
  try {
    const normalized = toEnglishDigits(timeStr.trim());
    const match = normalized.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
    if (!match) return 0;
    let h = parseInt(match[1], 10);
    const m = parseInt(match[2], 10);
    const ampm = (match[3] || '').toUpperCase();
    if (ampm === 'PM' && h < 12) h += 12;
    if (ampm === 'AM' && h === 12) h = 0;
    return h * 60 + m;
  } catch {
    return 0;
  }
}

/**
 * Resolves explicit numeric route number (if provided & positive) or extracts from routeName.
 */
export function resolveRouteNumber(routeNumber?: number, routeName?: string): number {
  if (typeof routeNumber === 'number' && !isNaN(routeNumber) && routeNumber > 0) {
    return routeNumber;
  }
  return extractRouteNumber(routeName);
}

/**
 * Safely splits a booking's fare into seatFare, cargoFare, and totalFare (backward compatible).
 */
export function getBookingFareParts(b: {
  seatFare?: number;
  cargoFare?: number;
  totalFare?: number;
}): { seatFare: number; cargoFare: number; totalFare: number } {
  const cargoFare = Math.max(0, Number(b.cargoFare) || 0);
  const totalFare = Math.max(0, Number(b.totalFare) || 0);
  const seatFare =
    b.seatFare !== undefined && b.seatFare !== null && !isNaN(Number(b.seatFare))
      ? Math.max(0, Number(b.seatFare))
      : Math.max(0, totalFare - cargoFare);
  return {
    seatFare,
    cargoFare,
    totalFare: seatFare + cargoFare,
  };
}

/**
 * Resolves gross passenger-paid amounts vs net commission-deducted amounts for tickets & display.
 */
export function getBookingTicketPrintParts(b: {
  seatFare?: number;
  grossSeatFare?: number;
  cargoFare?: number;
  totalFare?: number;
  grossTotalFare?: number;
  commissionPercent?: number;
  commissionAmount?: number;
}): {
  grossSeatFare: number;
  netSeatFare: number;
  cargoFare: number;
  grossTotalFare: number;
  netTotalFare: number;
  commissionPercent: number;
  commissionAmount: number;
} {
  const base = getBookingFareParts(b);
  const commissionPercent = Math.max(0, Math.min(100, Number(b.commissionPercent) || 0));
  const commissionAmount = Math.max(0, Number(b.commissionAmount) || 0);
  const grossSeatFare =
    b.grossSeatFare !== undefined && b.grossSeatFare !== null && !isNaN(Number(b.grossSeatFare))
      ? Math.max(0, Number(b.grossSeatFare))
      : base.seatFare + commissionAmount;
  const grossTotalFare =
    b.grossTotalFare !== undefined && b.grossTotalFare !== null && !isNaN(Number(b.grossTotalFare))
      ? Math.max(0, Number(b.grossTotalFare))
      : grossSeatFare + base.cargoFare;

  return {
    grossSeatFare,
    netSeatFare: base.seatFare,
    cargoFare: base.cargoFare,
    grossTotalFare,
    netTotalFare: base.totalFare,
    commissionPercent,
    commissionAmount,
  };
}

/**
 * Strips redundant route number prefixes such as "রুট নং - ১ - " or "১ নং রুট — " from route strings.
 */
export function stripRouteNumberPrefix(routeName?: string): string {
  if (!routeName) return '';
  let cleaned = routeName.trim();
  const prefixPatterns = [
    /^(?:রুট\s*(?:নং|নম্বর|no\.?)?\s*[-:.#]?\s*[০-৯0-9]+\s*[-–—:.]*\s*)/i,
    /^(?:[০-৯0-9]+\s*(?:নং|নম্বর)\s*রুট\s*[-–—:.]*\s*)/i,
    /^(?:route\s*(?:no\.?|#)?\s*[-:.]?\s*[০-৯0-9]+\s*[-–—:.]*\s*)/i,
    /^(?:#\s*[০-৯0-9]+\s*[-–—:.]*\s*)/i,
  ];
  for (const pat of prefixPatterns) {
    cleaned = cleaned.replace(pat, '').trim();
  }
  return cleaned || routeName.trim();
}

/**
 * Formats compact route label using route number + clean origin/destination without duplicate title text.
 */
export function formatCompactRouteDisplay(routeNumber?: number, routeName?: string): string {
  const cleanName = stripRouteNumberPrefix(routeName);
  const num = resolveRouteNumber(routeNumber, routeName);
  if (num !== Number.MAX_SAFE_INTEGER) {
    const bnNum = toBengaliDigits(num);
    return cleanName ? `#${bnNum} (${cleanName})` : `রুট #${bnNum}`;
  }
  return cleanName || 'অনির্ধারিত রুট';
}

export function getNowDhakaMinutes(): number {
  const now = new Date();
  const dhaka = new Date(now.getTime() + 6 * 3600 * 1000);
  return dhaka.getUTCHours() * 60 + dhaka.getUTCMinutes();
}

/**
 * Returns a map from schedule.id -> 1 | 2 | 3 for the 1st, 2nd, 3rd soonest upcoming DOWN departures
 * relative to current Asia/Dhaka date and time.
 */
export function getDownTripProximityRankMap(trips: Schedule[]): Map<string, 1 | 2 | 3> {
  const todayDhaka = getTodayDhakaDate();
  const nowMins = getNowDhakaMinutes();

  const upcomingDown = trips
    .filter((t) => {
      if (t.direction !== 'DOWN' || t.status === 'cancelled') return false;
      if (t.date > todayDhaka) return true;
      if (t.date === todayDhaka) {
        return parseDepartureTimeToMinutes(t.departureTime) >= nowMins;
      }
      return false;
    })
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return parseDepartureTimeToMinutes(a.departureTime) - parseDepartureTimeToMinutes(b.departureTime);
    });

  const rankMap = new Map<string, 1 | 2 | 3>();
  upcomingDown.slice(0, 3).forEach((t, idx) => {
    rankMap.set(t.id, (idx + 1) as 1 | 2 | 3);
  });
  return rankMap;
}

/**
 * Sorts Route items numerically by explicit routeNumber or extracted route number (1, 2, 3...), then alphabetically.
 */
export function sortRoutesByNumber<T extends { name: string; routeNumber?: number }>(routes: T[]): T[] {
  return [...routes].sort((a, b) => {
    const numA = resolveRouteNumber(a.routeNumber, a.name);
    const numB = resolveRouteNumber(b.routeNumber, b.name);
    if (numA !== numB) return numA - numB;
    return a.name.localeCompare(b.name, 'bn');
  });
}

export interface RouteScheduleGroup {
  routeNumber: number; // Explicit or extracted numeric route number or sequential fallback
  displayOrder: number; // 1, 2, 3...
  routeName: string;
  trips: (Schedule & { serialInRoute: number })[];
}

/**
 * Groups schedules by routeName, sorts route groups strictly by Route Number (1, 2, 3...),
 * and sorts trips inside each route group chronologically by departureTime (and date).
 */
export function groupSchedulesByRouteNumber(tripList: Schedule[]): RouteScheduleGroup[] {
  const routeMap = new Map<string, { routeNumber: number; trips: Schedule[] }>();
  for (const t of tripList) {
    const rName = (t.routeName || 'অনির্ধারিত রুট').trim();
    const rNum = resolveRouteNumber(t.routeNumber, rName);
    if (!routeMap.has(rName)) {
      routeMap.set(rName, { routeNumber: rNum, trips: [] });
    } else {
      const entry = routeMap.get(rName)!;
      if (rNum < entry.routeNumber) entry.routeNumber = rNum;
    }
    routeMap.get(rName)!.trips.push(t);
  }

  const entries = Array.from(routeMap.entries()).sort(([nameA, valA], [nameB, valB]) => {
    if (valA.routeNumber !== valB.routeNumber) return valA.routeNumber - valB.routeNumber;
    return nameA.localeCompare(nameB, 'bn');
  });

  return entries.map(([routeName, val], idx) => {
    const sortedTrips = [...val.trips].sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return (
        parseDepartureTimeToMinutes(a.departureTime) -
        parseDepartureTimeToMinutes(b.departureTime)
      );
    });

    return {
      routeNumber: val.routeNumber !== Number.MAX_SAFE_INTEGER ? val.routeNumber : idx + 1,
      displayOrder: idx + 1,
      routeName,
      trips: sortedTrips.map((t, tIdx) => ({
        ...t,
        serialInRoute: tIdx + 1,
      })),
    };
  });
}

export interface RouteShadeStyle {
  background: string;
  borderColor: string;
  textColor: string;
  badgeBackground: string;
  badgeTextColor: string;
  rowTint: string;
}

const LIGHT_TWO_TONE_ROUTE_PALETTE: RouteShadeStyle[] = [
  // 1. Sky -> Soft Indigo
  {
    background: 'linear-gradient(135deg, #e0f2fe 0%, #e0e7ff 100%)',
    borderColor: '#93c5fd',
    textColor: '#1e3a8a',
    badgeBackground: 'linear-gradient(135deg, #bae6fd 0%, #c7d2fe 100%)',
    badgeTextColor: '#1e3a8a',
    rowTint: '#f8fbff',
  },
  // 2. Mint -> Soft Emerald
  {
    background: 'linear-gradient(135deg, #dcfce7 0%, #ccfbf1 100%)',
    borderColor: '#86efac',
    textColor: '#065f46',
    badgeBackground: 'linear-gradient(135deg, #bbf7d0 0%, #99f6e4 100%)',
    badgeTextColor: '#064e3b',
    rowTint: '#f4fdf8',
  },
  // 3. Soft Peach -> Warm Amber
  {
    background: 'linear-gradient(135deg, #ffedd5 0%, #fef3c7 100%)',
    borderColor: '#fdba74',
    textColor: '#9a3412',
    badgeBackground: 'linear-gradient(135deg, #fed7aa 0%, #fde68a 100%)',
    badgeTextColor: '#7c2d12',
    rowTint: '#fffaf3',
  },
  // 4. Lavender -> Soft Rose
  {
    background: 'linear-gradient(135deg, #f3e8ff 0%, #fce7f3 100%)',
    borderColor: '#d8b4fe',
    textColor: '#6b21a8',
    badgeBackground: 'linear-gradient(135deg, #e9d5ff 0%, #fbcfe8 100%)',
    badgeTextColor: '#581c87',
    rowTint: '#fdf8ff',
  },
  // 5. Soft Cyan -> Pale Blue
  {
    background: 'linear-gradient(135deg, #cffafe 0%, #dbeafe 100%)',
    borderColor: '#67e8f9',
    textColor: '#155e75',
    badgeBackground: 'linear-gradient(135deg, #a5f3fc 0%, #bfdbfe 100%)',
    badgeTextColor: '#164e63',
    rowTint: '#f4fcff',
  },
  // 6. Soft Rose -> Peach Blush
  {
    background: 'linear-gradient(135deg, #ffe4e6 0%, #ffedd5 100%)',
    borderColor: '#fda4af',
    textColor: '#9f1239',
    badgeBackground: 'linear-gradient(135deg, #fecdd3 0%, #fed7aa 100%)',
    badgeTextColor: '#881337',
    rowTint: '#fff7f8',
  },
  // 7. Pale Lime -> Light Sage
  {
    background: 'linear-gradient(135deg, #ecfccb 0%, #dcfce7 100%)',
    borderColor: '#bef264',
    textColor: '#3f6212',
    badgeBackground: 'linear-gradient(135deg, #d9f99d 0%, #bbf7d0 100%)',
    badgeTextColor: '#365314',
    rowTint: '#f9fef2',
  },
  // 8. Soft Violet -> Ice Blue
  {
    background: 'linear-gradient(135deg, #ede9fe 0%, #e0f2fe 100%)',
    borderColor: '#c4b5fd',
    textColor: '#4c1d95',
    badgeBackground: 'linear-gradient(135deg, #ddd6fe 0%, #bae6fd 100%)',
    badgeTextColor: '#3b0764',
    rowTint: '#f9f7ff',
  },
];

/**
 * Returns a distinct light two-tone gradient shade for each numeric route number.
 */
export function getRouteShadeStyle(routeNumber?: number, routeName?: string): RouteShadeStyle {
  const num = resolveRouteNumber(routeNumber, routeName);
  const idx =
    num !== Number.MAX_SAFE_INTEGER && num > 0
      ? (num - 1) % LIGHT_TWO_TONE_ROUTE_PALETTE.length
      : 0;
  return LIGHT_TWO_TONE_ROUTE_PALETTE[idx];
}

/**
 * Transport sector trip counting standard:
 * - 1 UP single = 0.5 trip
 * - 1 DOWN single = 0.5 trip
 * - 1 UP + 1 DOWN (2 singles) = 1 trip
 */
export function roundTripUnits(units: number): number {
  return Math.round(units * 10) / 10;
}

export function countTransportTrips(
  items: ReadonlyArray<{ direction?: 'UP' | 'DOWN'; status?: string }>
): {
  trips: number;
  singles: number;
  upSingles: number;
  downSingles: number;
} {
  let upSingles = 0;
  let downSingles = 0;
  for (const item of items) {
    if (item.status === 'cancelled') continue;
    if (item.direction === 'DOWN') {
      downSingles += 1;
    } else {
      upSingles += 1;
    }
  }
  const singles = upSingles + downSingles;
  return {
    trips: roundTripUnits(singles * 0.5),
    singles,
    upSingles,
    downSingles,
  };
}

