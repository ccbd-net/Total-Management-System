import type { Counter, RouteItem } from '../types/index.ts';
import { toBengaliDigits } from './formatters.ts';

/**
 * Extracts a clean integer serial number (0, 1, 2, 3 ... 10) for a Counter
 * without leading zeros (e.g. 01 -> 1, CPM02 -> 2, CPM00 -> 0, 10 -> 10).
 */
export function getCounterSerialNumber(
  counter: Pick<Counter, 'serialNumber' | 'code' | 'name' | 'isSystemFixed'>
): number | null {
  if (
    typeof counter.serialNumber === 'number' &&
    Number.isFinite(counter.serialNumber) &&
    counter.serialNumber >= 0
  ) {
    return Math.floor(counter.serialNumber);
  }

  const code = String(counter.code || '').trim();
  const codeMatch = code.match(/(\d+)\s*$/);
  if (codeMatch) {
    const parsed = parseInt(codeMatch[1], 10);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed;
    }
  }

  const nameMatch = String(counter.name || '')
    .trim()
    .match(/^([0-9০-৯]+)[\s.)\-:]/);
  if (nameMatch) {
    const ascii = nameMatch[1].replace(/[০-৯]/g, (d) =>
      String('০১২৩৪৫৬৭৮৯'.indexOf(d))
    );
    const parsed = parseInt(ascii, 10);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed;
    }
  }

  return null;
}

/**
 * Formats counter serial strictly as 0, 1, 2, 3 ... 10 (never 01, 02, 03).
 */
export function formatCounterSerial(
  counter: Pick<Counter, 'serialNumber' | 'code' | 'name' | 'isSystemFixed'>,
  bengaliDigits: boolean = false
): string {
  const num = getCounterSerialNumber(counter);
  if (num === null) return '—';
  const str = String(num);
  return bengaliDigits ? toBengaliDigits(str) : str;
}

/**
 * Sorts counters strictly in 0, 1, 2, 3 ... 10 numeric serial order.
 * Unnumbered / system-fixed road counters appear after numbered ones.
 */
export function sortCountersBySerial<T extends Counter>(counters: T[]): T[] {
  return [...counters].sort((a, b) => {
    if (a.isSystemFixed && !b.isSystemFixed) return 1;
    if (!a.isSystemFixed && b.isSystemFixed) return -1;

    const sa = getCounterSerialNumber(a);
    const sb = getCounterSerialNumber(b);

    if (sa !== null && sb !== null && sa !== sb) {
      return sa - sb;
    }
    if (sa !== null && sb === null) return -1;
    if (sa === null && sb !== null) return 1;

    if (a.counterType !== b.counterType) {
      return a.counterType === 'master_booking' ? -1 : 1;
    }

    return (a.name || '').localeCompare(b.name || '', 'bn');
  });
}

function normalizePlaceToken(text?: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/কাউন্টার|বাসস্ট্যান্ড|বাস\s*স্ট্যান্ড|টার্মিনাল|স্টপেজ|পয়েন্ট|counter|terminal|stand/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function counterMatchesPlaceName(counter: Counter, placeName?: string): boolean {
  const target = normalizePlaceToken(placeName);
  if (!target || target.length < 2) return false;

  const haystack = normalizePlaceToken(`${counter.name} ${counter.address || ''}`);
  if (!haystack) return false;

  if (haystack.includes(target) || target.includes(haystack)) {
    return true;
  }

  const targetTokens = target.split(' ').filter((t) => t.length >= 2);
  const hayTokens = haystack.split(' ').filter((t) => t.length >= 2);
  return targetTokens.some((tt) => hayTokens.some((ht) => ht === tt || ht.includes(tt) || tt.includes(ht)));
}

export function isCounterGeoPinned(c?: Counter | null): boolean {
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
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export interface RouteCounterPlan {
  originCounter: Counter | null;
  destinationCounter: Counter | null;
  orderedCounters: Counter[];
}

/**
 * Resolves the counter sequence for a specific Route:
 * 1) Origin = 1st Master Booking counter matching route origin (or lowest serial 0,1,2... master_booking counter in that direction).
 * 2) Destination = Counter matching route destination name (searching active counters across directions, preferring pinned & matching).
 * 3) Intermediate counters = Serial-ordered counters (>= origin serial) excluding destination and exclusive terminals of other routes.
 */
export function buildRouteCounterPlan(
  route: RouteItem,
  allCounters: Counter[],
  allRoutes: RouteItem[] = []
): RouteCounterPlan {
  const active = sortCountersBySerial(allCounters.filter((c) => c.status === 'active'));
  const sameDirNonFixed = active.filter(
    (c) => c.tripDirection === route.direction && !c.isSystemFixed
  );

  // 1. Identify 1st Master Booking Counter for this route
  const sameDirMasters = sameDirNonFixed.filter((c) => c.counterType === 'master_booking');
  const originByName = sameDirMasters.find((c) => counterMatchesPlaceName(c, route.origin));
  const originCounter =
    originByName ||
    sameDirMasters[0] ||
    sameDirNonFixed.find((c) => counterMatchesPlaceName(c, route.origin)) ||
    sameDirNonFixed[0] ||
    null;

  // 2. Identify Destination Counter matching route.destination (check pinned across all active first, because e.g. ঢাকা/গুলিস্থান counter may be tagged DOWN)
  const destCandidates = active.filter(
    (c) =>
      !c.isSystemFixed &&
      c.id !== originCounter?.id &&
      counterMatchesPlaceName(c, route.destination)
  );
  const destinationCounter =
    destCandidates.find((c) => isCounterGeoPinned(c) && c.tripDirection === route.direction) ||
    destCandidates.find((c) => isCounterGeoPinned(c)) ||
    destCandidates.find((c) => c.tripDirection === route.direction) ||
    destCandidates[0] ||
    null;

  // 3. Identify other routes' exclusive destination names so e.g. সায়দাবাদ isn't mixed into মাদারীপুর - গুলিস্থান unless it's a stop
  const otherRouteDestNames = allRoutes
    .filter((r) => r.id !== route.id && r.direction === route.direction)
    .map((r) => r.destination)
    .filter(
      (dest) =>
        normalizePlaceToken(dest) !== normalizePlaceToken(route.destination) &&
        !(route.intermediateStops || []).some(
          (st) => normalizePlaceToken(st) === normalizePlaceToken(dest)
        )
    );

  const originSerial = originCounter ? getCounterSerialNumber(originCounter) : null;
  const destSerial =
    destinationCounter && destinationCounter.tripDirection === route.direction
      ? getCounterSerialNumber(destinationCounter)
      : null;

  const intermediates = sameDirNonFixed.filter((c) => {
    if (originCounter && c.id === originCounter.id) return false;
    if (destinationCounter && c.id === destinationCounter.id) return false;

    // Exclude another terminal destination unless explicitly listed in intermediateStops
    const matchesOtherTerminal = otherRouteDestNames.some((otherDest) =>
      counterMatchesPlaceName(c, otherDest)
    );
    if (matchesOtherTerminal) return false;

    const cSerial = getCounterSerialNumber(c);
    if (originSerial !== null && cSerial !== null && cSerial < originSerial) {
      return false;
    }
    if (destSerial !== null && cSerial !== null && cSerial > destSerial) {
      return false;
    }

    return true;
  });

  const orderedCounters: Counter[] = [];
  if (originCounter) orderedCounters.push(originCounter);
  for (const c of intermediates) {
    if (!orderedCounters.some((x) => x.id === c.id)) {
      orderedCounters.push(c);
    }
  }
  if (destinationCounter && !orderedCounters.some((x) => x.id === destinationCounter.id)) {
    orderedCounters.push(destinationCounter);
  }

  return {
    originCounter,
    destinationCounter,
    orderedCounters,
  };
}
