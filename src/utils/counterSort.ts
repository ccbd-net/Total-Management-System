import type { Counter, RouteItem, Schedule } from '../types/index.ts';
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
 * Resolves the counter sequence for a specific Route (both UP & DOWN):
 * 1) Explicit Route Assignment (`counter.routeIds?.includes(route.id)`):
 *    If 1 or more active non-fixed counters are explicitly assigned to this route,
 *    ONLY those counters are included — zero off-route or backward counters from other branches.
 * 2) Strict Fallback (when no counters have `routeIds` for this route yet):
 *    - Excludes counters explicitly bound ONLY to other routes.
 *    - Matches Origin counter by `route.origin`, Destination counter by `route.destination`.
 *    - Matches Intermediates strictly by `route.intermediateStops` (when present) or route name tokens
 *      when multiple active routes exist in the same direction, respecting serial bounds (`>= originSerial` and `<= destSerial`).
 */
export function buildRouteCounterPlan(
  route: RouteItem,
  allCounters: Counter[],
  allRoutes: RouteItem[] = []
): RouteCounterPlan {
  const activeNonFixed = sortCountersBySerial(
    allCounters.filter((c) => c.status === 'active' && !c.isSystemFixed)
  );
  const sameDirNonFixed = activeNonFixed.filter((c) => c.tripDirection === route.direction);
  const routeStops = (route.intermediateStops || [])
    .map((s) => String(s || '').trim())
    .filter(Boolean);

  const sortIntermediates = (items: Counter[]): Counter[] => {
    const baseSorted = sortCountersBySerial(items);
    if (routeStops.length === 0) return baseSorted;
    return [...baseSorted].sort((a, b) => {
      const idxA = routeStops.findIndex((st) => counterMatchesPlaceName(a, st));
      const idxB = routeStops.findIndex((st) => counterMatchesPlaceName(b, st));
      if (idxA !== -1 && idxB !== -1 && idxA !== idxB) return idxA - idxB;
      if (idxA !== -1 && idxB === -1) return -1;
      if (idxA === -1 && idxB !== -1) return 1;
      return 0;
    });
  };

  // 1. Explicit per-route counter assignment has absolute priority (works identically for UP & DOWN)
  const explicitAssigned = activeNonFixed.filter(
    (c) => Array.isArray(c.routeIds) && c.routeIds.includes(route.id)
  );

  if (explicitAssigned.length > 0) {
    const explicitSameDir = explicitAssigned.filter((c) => c.tripDirection === route.direction);
    const originCounter =
      explicitAssigned.find(
        (c) => c.tripDirection === route.direction && counterMatchesPlaceName(c, route.origin)
      ) ||
      explicitAssigned.find((c) => counterMatchesPlaceName(c, route.origin)) ||
      explicitSameDir.find((c) => c.counterType === 'master_booking') ||
      explicitAssigned.find((c) => c.counterType === 'master_booking') ||
      explicitSameDir[0] ||
      explicitAssigned[0] ||
      null;

    const destCandidates = explicitAssigned.filter(
      (c) => c.id !== originCounter?.id && counterMatchesPlaceName(c, route.destination)
    );
    const destinationCounter =
      destCandidates.find((c) => isCounterGeoPinned(c) && c.tripDirection === route.direction) ||
      destCandidates.find((c) => isCounterGeoPinned(c)) ||
      destCandidates[0] ||
      (explicitAssigned.length > 1
        ? explicitAssigned.filter((c) => c.id !== originCounter?.id).slice(-1)[0] || null
        : null);

    const intermediates = sortIntermediates(
      explicitAssigned.filter(
        (c) => c.id !== originCounter?.id && c.id !== destinationCounter?.id
      )
    );

    const orderedCounters: Counter[] = [];
    if (originCounter) orderedCounters.push(originCounter);
    for (const c of intermediates) {
      if (!orderedCounters.some((x) => x.id === c.id)) orderedCounters.push(c);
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

  // 2. Strict Unassigned Fallback (never mix counters explicitly assigned to other routes, nor earlier/other branch points)
  const sameDirRoutes = allRoutes.filter(
    (r) => r.direction === route.direction && r.status === 'active'
  );
  const hasMultipleRoutesInDir = sameDirRoutes.length > 1;

  const isEligibleForFallback = (c: Counter): boolean => {
    if (Array.isArray(c.routeIds) && c.routeIds.length > 0 && !c.routeIds.includes(route.id)) {
      return false;
    }
    return true;
  };

  const eligibleSameDir = sameDirNonFixed.filter(isEligibleForFallback);
  const eligibleSameDirMasters = eligibleSameDir.filter((c) => c.counterType === 'master_booking');
  const eligibleAll = activeNonFixed.filter(isEligibleForFallback);

  // Origin counter: prefer exact origin place name match; only fall back to master[0] if single route in this direction
  const originByNameSameDir =
    eligibleSameDirMasters.find((c) => counterMatchesPlaceName(c, route.origin)) ||
    eligibleSameDir.find((c) => counterMatchesPlaceName(c, route.origin));
  const originByNameCrossDir = eligibleAll.find((c) => counterMatchesPlaceName(c, route.origin));
  const originCounter =
    originByNameSameDir ||
    originByNameCrossDir ||
    (!hasMultipleRoutesInDir ? eligibleSameDirMasters[0] || eligibleSameDir[0] : null) ||
    eligibleSameDirMasters[0] ||
    null;

  // Destination counter: prefer matching destination place name (pinned + same dir first)
  const destCandidates = eligibleAll.filter(
    (c) => c.id !== originCounter?.id && counterMatchesPlaceName(c, route.destination)
  );
  const destinationCounter =
    destCandidates.find((c) => isCounterGeoPinned(c) && c.tripDirection === route.direction) ||
    destCandidates.find((c) => isCounterGeoPinned(c)) ||
    destCandidates.find((c) => c.tripDirection === route.direction) ||
    destCandidates[0] ||
    null;

  // Other routes' exclusive destination terminals
  const otherRouteDestNames = allRoutes
    .filter((r) => r.id !== route.id && r.direction === route.direction)
    .map((r) => r.destination)
    .filter(
      (dest) =>
        normalizePlaceToken(dest) !== normalizePlaceToken(route.destination) &&
        !routeStops.some((st) => normalizePlaceToken(st) === normalizePlaceToken(dest))
    );

  const originSerial = originCounter ? getCounterSerialNumber(originCounter) : null;
  const destSerial =
    destinationCounter && destinationCounter.tripDirection === route.direction
      ? getCounterSerialNumber(destinationCounter)
      : null;

  const isWithinSerialBounds = (c: Counter): boolean => {
    const cSerial = getCounterSerialNumber(c);
    if (originSerial !== null && cSerial !== null && cSerial < originSerial) {
      return false;
    }
    if (destSerial !== null && cSerial !== null && cSerial > destSerial) {
      return false;
    }
    return true;
  };

  let rawIntermediates: Counter[] = [];

  if (routeStops.length > 0) {
    // Strictly include only counters matching declared intermediateStops on this route
    rawIntermediates = eligibleAll.filter((c) => {
      if (originCounter && c.id === originCounter.id) return false;
      if (destinationCounter && c.id === destinationCounter.id) return false;
      if (c.tripDirection !== route.direction) {
        // Cross-direction stop allowed only if exact stop match and not assigned elsewhere
        return routeStops.some((st) => counterMatchesPlaceName(c, st));
      }
      if (!isWithinSerialBounds(c)) return false;
      return routeStops.some((st) => counterMatchesPlaceName(c, st));
    });
  } else if (hasMultipleRoutesInDir) {
    // Multiple routes exist in this direction and no intermediateStops specified:
    // include only counters whose name matches a stop/place token in route.name so unrelated branch counters stay out
    const routeNameSegments = String(route.name || '')
      .split(/[-–—→>,]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    rawIntermediates = eligibleSameDir.filter((c) => {
      if (originCounter && c.id === originCounter.id) return false;
      if (destinationCounter && c.id === destinationCounter.id) return false;
      if (!isWithinSerialBounds(c)) return false;
      const matchesOtherTerminal = otherRouteDestNames.some((otherDest) =>
        counterMatchesPlaceName(c, otherDest)
      );
      if (matchesOtherTerminal) return false;
      return routeNameSegments.some((seg) => counterMatchesPlaceName(c, seg));
    });
  } else {
    // Single route in this direction with no intermediateStops specified
    rawIntermediates = eligibleSameDir.filter((c) => {
      if (originCounter && c.id === originCounter.id) return false;
      if (destinationCounter && c.id === destinationCounter.id) return false;
      if (!isWithinSerialBounds(c)) return false;
      const matchesOtherTerminal = otherRouteDestNames.some((otherDest) =>
        counterMatchesPlaceName(c, otherDest)
      );
      return !matchesOtherTerminal;
    });
  }

  const intermediates = sortIntermediates(rawIntermediates);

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

function stripRouteNumForMatch(text?: string): string {
  return String(text || '')
    .replace(/^\s*\d+\.\s*/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function findRouteForSchedule(
  schedule: Pick<Schedule, 'routeId' | 'routeName' | 'routeNumber' | 'direction'> | null | undefined,
  routes: RouteItem[]
): RouteItem | null {
  if (!schedule || !Array.isArray(routes) || routes.length === 0) return null;

  if (schedule.routeId) {
    const exact = routes.find((r) => r.id === schedule.routeId);
    if (exact) return exact;
  }

  const sameDir = routes.filter((r) => r.direction === schedule.direction);
  const targetName = stripRouteNumForMatch(schedule.routeName);

  if (targetName) {
    const byName = sameDir.find((r) => stripRouteNumForMatch(r.name) === targetName);
    if (byName) return byName;
  }

  if (typeof schedule.routeNumber === 'number' && schedule.routeNumber > 0) {
    const byNum = sameDir.find((r) => r.routeNumber === schedule.routeNumber);
    if (byNum) return byNum;
  }

  return null;
}

export interface RouteScopedBookingCountersResult {
  matchedRoute: RouteItem | null;
  counters: Counter[];
  isUsingExplicitTags: boolean;
}

/**
 * Returns ONLY counters valid for the active schedule's route & direction (UP or DOWN),
 * sorted strictly in counter serial order (0, 1, 2, ...).
 *
 * Priority:
 * 1) If the matched route has explicit counter tags (`counter.routeIds?.includes(route.id)`),
 *    return ONLY those tagged active counters in that direction.
 * 2) Otherwise (fallback when route has no explicit tags yet), exclude counters tagged exclusively
 *    to OTHER routes and exclude exclusive origins/destinations of OTHER same-direction routes.
 */
export function getCountersForScheduleBooking(params: {
  schedule?: Pick<Schedule, 'routeId' | 'routeName' | 'routeNumber' | 'direction'> | null;
  direction: 'UP' | 'DOWN';
  counters: Counter[];
  routes: RouteItem[];
  isRoadMode?: boolean;
}): RouteScopedBookingCountersResult {
  const { schedule, direction, counters, routes, isRoadMode = false } = params;
  const effectiveDir: 'UP' | 'DOWN' = schedule?.direction || direction;
  const activeDirCounters = sortCountersBySerial(
    counters.filter((c) => c.status === 'active' && c.tripDirection === effectiveDir)
  );
  const matchedRoute = findRouteForSchedule(schedule, routes);

  if (isRoadMode) {
    const roadDirCounters = activeDirCounters.filter((c) => c.counterType === 'road_booking');
    if (matchedRoute) {
      const explicitRoadTagged = roadDirCounters.filter(
        (c) => !c.isSystemFixed && Array.isArray(c.routeIds) && c.routeIds.includes(matchedRoute.id)
      );
      if (explicitRoadTagged.length > 0) {
        return {
          matchedRoute,
          counters: sortCountersBySerial(explicitRoadTagged),
          isUsingExplicitTags: true,
        };
      }
      // Fallback in road mode: keep untagged road counters + system-fixed road counter
      const fallbackRoad = roadDirCounters.filter(
        (c) => c.isSystemFixed || !Array.isArray(c.routeIds) || c.routeIds.length === 0
      );
      return {
        matchedRoute,
        counters: sortCountersBySerial(fallbackRoad.length > 0 ? fallbackRoad : roadDirCounters),
        isUsingExplicitTags: false,
      };
    }
    return {
      matchedRoute: null,
      counters: roadDirCounters,
      isUsingExplicitTags: false,
    };
  }

  if (matchedRoute) {
    // 1) Explicit route-tagged counters in this direction
    const explicitTagged = activeDirCounters.filter(
      (c) => !c.isSystemFixed && Array.isArray(c.routeIds) && c.routeIds.includes(matchedRoute.id)
    );
    if (explicitTagged.length > 0) {
      return {
        matchedRoute,
        counters: sortCountersBySerial(explicitTagged),
        isUsingExplicitTags: true,
      };
    }

    // 2) Fallback when this route has no explicit tags yet:
    //    Exclude counters explicitly tagged to other routes AND other routes' exclusive origin/destination points
    const sameDirRoutes = routes.filter(
      (r) => r.status === 'active' && r.direction === effectiveDir
    );
    const currentRoutePlaces = new Set(
      [matchedRoute.origin, matchedRoute.destination, ...(matchedRoute.intermediateStops || [])]
        .map((p) => normalizePlaceToken(p))
        .filter(Boolean)
    );
    const otherExclusivePlaces = sameDirRoutes
      .filter((r) => r.id !== matchedRoute.id)
      .flatMap((r) => [r.origin, r.destination])
      .filter((place) => {
        const tok = normalizePlaceToken(place);
        return Boolean(tok) && !currentRoutePlaces.has(tok);
      });

    const eligibleFallback = activeDirCounters.filter((c) => {
      if (c.isSystemFixed) return false;
      if (Array.isArray(c.routeIds) && c.routeIds.length > 0 && !c.routeIds.includes(matchedRoute.id)) {
        return false;
      }
      if (otherExclusivePlaces.some((op) => counterMatchesPlaceName(c, op))) {
        return false;
      }
      return true;
    });

    if (eligibleFallback.length > 0) {
      return {
        matchedRoute,
        counters: sortCountersBySerial(eligibleFallback),
        isUsingExplicitTags: false,
      };
    }
  }

  const nonFixed = activeDirCounters.filter((c) => !c.isSystemFixed);
  return {
    matchedRoute,
    counters: nonFixed.length > 0 ? nonFixed : activeDirCounters,
    isUsingExplicitTags: false,
  };
}

