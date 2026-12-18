/// <reference types="google.maps" />
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  Pin,
  InfoWindow,
  useMap,
  useMapsLibrary,
  useAdvancedMarkerRef,
} from '@vis.gl/react-google-maps';
import {
  MapPin,
  Navigation,
  Clock,
  Save,
  RotateCcw,
  Trash2,
  AlertCircle,
  CheckCircle2,
  Route as RouteIcon,
} from 'lucide-react';
import { Counter, RouteItem } from '../types';
import { api } from '../services/api';
import { toBengaliDigits } from '../utils/formatters';
import {
  buildRouteCounterPlan,
  formatCounterSerial,
  getCounterSerialNumber,
  isCounterGeoPinned,
  sortCountersBySerial,
} from '../utils/counterSort';
import { sortRoutesByNumber } from '../utils/routeSort';
import { haversineDistanceKm } from '../utils/departureTiming';

const GOOGLE_MAPS_API_KEY = (import.meta as any).env?.VITE_GOOGLE_MAPS_API_KEY || '';
const GMP_ATTRIBUTION_IDS = ['gmp_mcp_codeassist_v1_aistudio'];
const DEFAULT_MAP_CENTER: google.maps.LatLngLiteral = { lat: 23.45, lng: 90.2 };

function isQuotaError(err: unknown): boolean {
  const msg = String(
    (err as any)?.message || (err as any)?.code || (err as any)?.status || err || ''
  );
  return /OverQuotaMapError|QuotaExceededError|RESOURCE_EXHAUSTED|OVER_QUERY_LIMIT|\b429\b/i.test(
    msg
  );
}

function notifyQuotaExceeded() {
  try {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  } catch {}
}

function parseValidCoord(val: unknown): number | null {
  if (val === undefined || val === null || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

function isCounterPinned(c: Counter): boolean {
  const lat = parseValidCoord(c.lat);
  const lng = parseValidCoord(c.lng);
  return (
    lat !== null &&
    lng !== null &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

// ---------- Counter Pin Picker (Used in CountersPage Add/Edit Modal) ----------

interface CounterCoordinatePickerProps {
  latStr: string;
  lngStr: string;
  counterName?: string;
  onChangeCoords: (latStr: string, lngStr: string) => void;
  onClearCoords: () => void;
}

const PickerMarkerWithWindow: React.FC<{
  position: google.maps.LatLngLiteral;
  title: string;
}> = ({ position, title }) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [open, setOpen] = useState(false);

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={position}
        title={title}
        onClick={() => setOpen((v) => !v)}
      >
        <Pin background="#1d4ed8" borderColor="#1e3a8a" glyphColor="#ffffff" scale={1.15} />
      </AdvancedMarker>
      {open && marker && (
        <InfoWindow anchor={marker} onCloseClick={() => setOpen(false)}>
          <div className="text-xs font-bold text-slate-900 space-y-0.5">
            <div>{title || 'নির্বাচিত কাউন্টার'}</div>
            <div className="font-mono text-[11px] text-slate-600">
              {position.lat.toFixed(6)}, {position.lng.toFixed(6)}
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

export const CounterCoordinatePicker: React.FC<CounterCoordinatePickerProps> = ({
  latStr,
  lngStr,
  counterName,
  onChangeCoords,
  onClearCoords,
}) => {
  const parsedLat = parseValidCoord(latStr);
  const parsedLng = parseValidCoord(lngStr);
  const hasValidPoint =
    parsedLat !== null &&
    parsedLng !== null &&
    parsedLat >= -90 &&
    parsedLat <= 90 &&
    parsedLng >= -180 &&
    parsedLng <= 180;

  const initialCenter = useMemo<google.maps.LatLngLiteral>(() => {
    if (hasValidPoint && parsedLat !== null && parsedLng !== null) {
      return { lat: parsedLat, lng: parsedLng };
    }
    return DEFAULT_MAP_CENTER;
  }, [hasValidPoint, parsedLat, parsedLng]);

  const handleMapClick = (e: any) => {
    const latLng = e?.detail?.latLng;
    if (!latLng) return;
    const lat = Number(latLng.lat);
    const lng = Number(latLng.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      onChangeCoords(lat.toFixed(6), lng.toFixed(6));
    }
  };

  return (
    <div className="rounded-xl border border-[#b6c5d8] dark:border-[#2a4575] bg-[#f8fafc] dark:bg-[#0d1c36] p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800 dark:text-slate-100">
          <MapPin className="w-4 h-4 text-[#1d4ed8] dark:text-[#00f0ff]" />
          <span>গুগোল ম্যাপে কাউন্টারের অবস্থান (Lat / Lng)</span>
        </div>
        {hasValidPoint && (
          <button
            type="button"
            onClick={onClearCoords}
            className="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-700/60 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
            পিন মুছুন
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">
            Latitude (অক্ষাংশ)
          </label>
          <input
            type="number"
            step="any"
            value={latStr}
            onChange={(e) => onChangeCoords(e.target.value, lngStr)}
            placeholder="যেমন: 23.164100"
            className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-[#2a4575] bg-white dark:bg-[#071124] text-xs font-mono font-bold text-slate-900 dark:text-white"
          />
        </div>
        <div>
          <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">
            Longitude (দ্রাঘিমাংশ)
          </label>
          <input
            type="number"
            step="any"
            value={lngStr}
            onChange={(e) => onChangeCoords(latStr, e.target.value)}
            placeholder="যেমন: 90.189700"
            className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-[#2a4575] bg-white dark:bg-[#071124] text-xs font-mono font-bold text-slate-900 dark:text-white"
          />
        </div>
      </div>

      {GOOGLE_MAPS_API_KEY ? (
        <div className="space-y-1">
          <div className="w-full h-56 rounded-xl overflow-hidden border border-slate-300 dark:border-[#2a4575]">
            <APIProvider apiKey={GOOGLE_MAPS_API_KEY} libraries={['marker']}>
              <GoogleMap
                mapId="DEMO_MAP_ID"
                internalUsageAttributionIds={GMP_ATTRIBUTION_IDS}
                defaultCenter={initialCenter}
                defaultZoom={hasValidPoint ? 14 : 8}
                gestureHandling="greedy"
                onClick={handleMapClick}
                className="w-full h-full"
              >
                {hasValidPoint && parsedLat !== null && parsedLng !== null && (
                  <PickerMarkerWithWindow
                    position={{ lat: parsedLat, lng: parsedLng }}
                    title={counterName?.trim() || 'কাউন্টার পিন'}
                  />
                )}
              </GoogleMap>
            </APIProvider>
          </div>
          <p className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
            ম্যাপের যেকোনো স্থানে ক্লিক করলে স্বয়ংক্রিয়ভাবে Lat ও Lng নম্বর বসে যাবে, অথবা উপরে সরাসরি লিখুন।
          </p>
        </div>
      ) : (
        <div className="rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-700/60 px-2.5 py-2 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
          গুগোল ম্যাপস কী কনফিগার করা নেই; চাইলে হাতে Lat/Lng নম্বর বসাতে পারবেন।
        </div>
      )}
    </div>
  );
};

// ---------- Route Directions + Counter ETA Planner ----------

interface CounterComputedMetric {
  counterId: string;
  cumulativeMinutes: number;
  cumulativeDistanceKm: number;
  legMinutes: number;
  legDistanceKm: number;
}

const CounterPinMarker: React.FC<{
  counter: Counter;
  orderNumber: number;
  serialText: string;
  roleTag: 'origin' | 'destination' | 'waypoint';
  metric?: CounterComputedMetric;
  isActive: boolean;
  onSelect: () => void;
  onClose: () => void;
}> = ({
  counter,
  orderNumber,
  serialText,
  roleTag,
  metric,
  isActive,
  onSelect,
  onClose,
}) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const lat = Number(counter.lat);
  const lng = Number(counter.lng);
  const estMin =
    metric?.cumulativeMinutes ?? counter.estimatedMinutesFromOrigin ?? 0;
  const estKm = metric?.cumulativeDistanceKm ?? counter.estimatedDistanceKm ?? 0;
  const pinColor =
    roleTag === 'origin'
      ? '#15803d'
      : roleTag === 'destination'
      ? '#dc2626'
      : counter.seatColor || '#1d4ed8';

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat, lng }}
        title={`${serialText}. ${counter.name}`}
        onClick={onSelect}
      >
        <Pin
          background={pinColor}
          borderColor="#0f172a"
          glyphColor="#ffffff"
          scale={roleTag === 'waypoint' ? 1.1 : 1.25}
        >
          <span className="text-[11px] font-extrabold text-white">
            {serialText}
          </span>
        </Pin>
      </AdvancedMarker>
      {isActive && marker && (
        <InfoWindow anchor={marker} onCloseClick={onClose}>
          <div className="min-w-[185px] space-y-1 text-slate-900">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="px-1.5 py-0.5 rounded bg-slate-900 text-white text-[10px] font-mono font-extrabold">
                {serialText}
              </span>
              <span className="text-xs font-extrabold">
                {counter.name} ({counter.code})
              </span>
            </div>
            <div className="text-[10.5px] font-bold text-slate-700">
              {roleTag === 'origin'
                ? '১ম মাস্টার বুকিং (শুরু · ০ কিমি)'
                : roleTag === 'destination'
                ? 'গন্তব্য কাউন্টার (শেষ)'
                : `মধ্যবর্তী কাউন্টার (#${toBengaliDigits(orderNumber)})`}
            </div>
            <div className="text-[10.5px] font-mono text-slate-600">
              {lat.toFixed(5)}, {lng.toFixed(5)}
            </div>
            <div className="text-[11px] font-bold text-[#1d4ed8]">
              সময়: +{toBengaliDigits(estMin)} মিনিট · দূরত্ব: {toBengaliDigits(estKm)} কিমি
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

interface RouteMapCanvasProps {
  pinnedCounters: Counter[];
  computeNonce: number;
  onComputedMetrics: (
    metricsById: Record<string, CounterComputedMetric>,
    summary: { totalDistanceKm: number; totalMinutes: number }
  ) => void;
  onStatusChange: (status: { loading: boolean; error: string | null }) => void;
}

const RouteMapCanvasInner: React.FC<RouteMapCanvasProps> = ({
  pinnedCounters,
  computeNonce,
  onComputedMetrics,
  onStatusChange,
}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastComputedKeyRef = useRef<string>('');
  const inFlightRef = useRef<{ key: string; promise: Promise<any> } | null>(null);
  const [activeCounterId, setActiveCounterId] = useState<string | null>(null);
  const [computedMap, setComputedMap] = useState<
    Record<string, CounterComputedMetric>
  >({});

  const onComputedMetricsRef = useRef(onComputedMetrics);
  onComputedMetricsRef.current = onComputedMetrics;
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;

  const routeKey = useMemo(() => {
    const coordsSig = pinnedCounters
      .map((c) => `${c.id}:${Number(c.lat).toFixed(6)},${Number(c.lng).toFixed(6)}`)
      .join('|');
    return `${computeNonce}::${coordsSig}`;
  }, [pinnedCounters, computeNonce]);

  useEffect(() => {
    if (!map) return;
    if (pinnedCounters.length === 1) {
      const only = pinnedCounters[0];
      map.setCenter({ lat: Number(only.lat), lng: Number(only.lng) });
      map.setZoom(13);
    }
  }, [map, pinnedCounters]);

  useEffect(() => {
    if (!routesLib || !map) return;

    // Clear previous polylines whenever pinned counters change
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];

    if (pinnedCounters.length < 2) {
      onStatusChangeRef.current({ loading: false, error: null });
      return;
    }

    if (lastComputedKeyRef.current === routeKey) {
      return;
    }

    let cancelled = false;
    const origin = {
      lat: Number(pinnedCounters[0].lat),
      lng: Number(pinnedCounters[0].lng),
    };
    const destination = {
      lat: Number(pinnedCounters[pinnedCounters.length - 1].lat),
      lng: Number(pinnedCounters[pinnedCounters.length - 1].lng),
    };
    const intermediates = pinnedCounters.slice(1, -1).map((c) => ({
      location: { lat: Number(c.lat), lng: Number(c.lng) },
    }));

    let activePromise: Promise<any>;
    if (inFlightRef.current?.key === routeKey) {
      activePromise = inFlightRef.current.promise;
    } else {
      const request: any = {
        origin,
        destination,
        ...(intermediates.length > 0 ? { intermediates } : {}),
        travelMode: 'DRIVING',
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport', 'legs'],
      };
      activePromise = routesLib.Route.computeRoutes(request);
      inFlightRef.current = { key: routeKey, promise: activePromise };
    }

    onStatusChangeRef.current({ loading: true, error: null });

    activePromise
      .then((res: any) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === routeKey) {
          inFlightRef.current = null;
        }
        lastComputedKeyRef.current = routeKey;

        const routes = res?.routes || [];
        if (routes.length === 0) {
          onStatusChangeRef.current({
            loading: false,
            error: 'পিন করা কাউন্টারগুলোর মাঝে গুগোল ম্যাপস রুট পাওয়া যায়নি।',
          });
          return;
        }

        const primaryRoute = routes[0];
        if (typeof primaryRoute.createPolylines === 'function') {
          const newPolylines: google.maps.Polyline[] = primaryRoute.createPolylines();
          newPolylines.forEach((polyline) => {
            polyline.setOptions({
              strokeColor: '#1d4ed8',
              strokeWeight: 5,
            });
            polyline.setMap(map);
          });
          polylinesRef.current = newPolylines;
        }

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport);
        }

        const legs: any[] = Array.isArray(primaryRoute.legs) ? primaryRoute.legs : [];
        const nextMetrics: Record<string, CounterComputedMetric> = {};
        let cumMs = 0;
        let cumMeters = 0;

        pinnedCounters.forEach((c, idx) => {
          if (idx === 0) {
            nextMetrics[c.id] = {
              counterId: c.id,
              cumulativeMinutes: 0,
              cumulativeDistanceKm: 0,
              legMinutes: 0,
              legDistanceKm: 0,
            };
            return;
          }
          const leg = legs[idx - 1];
          const legMs = Number(leg?.durationMillis ?? 0);
          const legDist = Number(leg?.distanceMeters ?? 0);
          cumMs += Number.isFinite(legMs) ? legMs : 0;
          cumMeters += Number.isFinite(legDist) ? legDist : 0;

          nextMetrics[c.id] = {
            counterId: c.id,
            cumulativeMinutes: Math.round(cumMs / 60000),
            cumulativeDistanceKm: Number((cumMeters / 1000).toFixed(1)),
            legMinutes: Math.round((Number.isFinite(legMs) ? legMs : 0) / 60000),
            legDistanceKm: Number(
              ((Number.isFinite(legDist) ? legDist : 0) / 1000).toFixed(1)
            ),
          };
        });

        const totalDistKm = Number(
          ((Number(primaryRoute.distanceMeters || cumMeters) || 0) / 1000).toFixed(1)
        );
        const totalMin = Math.round(
          (Number(primaryRoute.durationMillis || cumMs) || 0) / 60000
        );

        setComputedMap(nextMetrics);
        onComputedMetricsRef.current(nextMetrics, {
          totalDistanceKm: totalDistKm,
          totalMinutes: totalMin,
        });
        onStatusChangeRef.current({ loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === routeKey) {
          inFlightRef.current = null;
        }
        // Latch failed key so we never auto-retry on quota or invalid input failures
        lastComputedKeyRef.current = routeKey;
        if (isQuotaError(err)) {
          notifyQuotaExceeded();
        }
        onStatusChangeRef.current({
          loading: false,
          error:
            err instanceof Error
              ? `রুট ডাইরেকশন পাওয়া যায়নি: ${err.message}`
              : 'রুট ডাইরেকশন লোড করতে সমস্যা হয়েছে।',
        });
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, pinnedCounters, routeKey]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  const defaultCenter = useMemo<google.maps.LatLngLiteral>(() => {
    if (pinnedCounters.length > 0) {
      return {
        lat: Number(pinnedCounters[0].lat),
        lng: Number(pinnedCounters[0].lng),
      };
    }
    return DEFAULT_MAP_CENTER;
  }, [pinnedCounters]);

  return (
    <GoogleMap
      mapId="DEMO_MAP_ID"
      internalUsageAttributionIds={GMP_ATTRIBUTION_IDS}
      defaultCenter={defaultCenter}
      defaultZoom={9}
      gestureHandling="greedy"
      className="w-full h-full"
    >
      {pinnedCounters.map((counter, idx) => {
        const serialNum = getCounterSerialNumber(counter);
        const serialText = serialNum !== null ? String(serialNum) : String(idx);
        const roleTag: 'origin' | 'destination' | 'waypoint' =
          idx === 0
            ? 'origin'
            : idx === pinnedCounters.length - 1 && pinnedCounters.length > 1
            ? 'destination'
            : 'waypoint';
        return (
          <CounterPinMarker
            key={counter.id}
            counter={counter}
            orderNumber={idx + 1}
            serialText={serialText}
            roleTag={roleTag}
            metric={computedMap[counter.id]}
            isActive={activeCounterId === counter.id}
            onSelect={() => setActiveCounterId(counter.id)}
            onClose={() => setActiveCounterId(null)}
          />
        );
      })}
    </GoogleMap>
  );
};

interface GoogleRouteEtaPlannerProps {
  counters: Counter[];
  routes?: RouteItem[];
  direction: 'UP' | 'DOWN';
  canManage: boolean;
  onSavedCounters: (updatedCounters: Counter[]) => void;
  onSavedRouteDistance?: (updatedRoute: RouteItem) => void;
}

export const GoogleRouteEtaPlanner: React.FC<GoogleRouteEtaPlannerProps> = ({
  counters,
  routes = [],
  direction,
  canManage,
  onSavedCounters,
  onSavedRouteDistance,
}) => {
  const directionRoutes = useMemo(
    () =>
      sortRoutesByNumber(
        routes.filter((r) => r.direction === direction && r.status === 'active')
      ),
    [routes, direction]
  );

  const [selectedRouteId, setSelectedRouteId] = useState<string>('');
  const [overrideOriginId, setOverrideOriginId] = useState<string>('');
  const [overrideDestId, setOverrideDestId] = useState<string>('');
  const [syncRouteDistance, setSyncRouteDistance] = useState<boolean>(true);
  const [routeCounterChecklistIds, setRouteCounterChecklistIds] = useState<string[] | null>(null);
  const [savingRouteCounters, setSavingRouteCounters] = useState<boolean>(false);

  useEffect(() => {
    setOverrideOriginId('');
    setOverrideDestId('');
    setRouteCounterChecklistIds(null);
    if (directionRoutes.length > 0) {
      setSelectedRouteId((cur) =>
        directionRoutes.some((r) => r.id === cur) ? cur : directionRoutes[0].id
      );
    } else {
      setSelectedRouteId('ALL');
    }
  }, [directionRoutes, direction]);

  const selectedRoute = useMemo(
    () => directionRoutes.find((r) => r.id === selectedRouteId) || null,
    [directionRoutes, selectedRouteId]
  );

  const allActiveSorted = useMemo(
    () =>
      sortCountersBySerial(
        counters.filter((c) => c.status === 'active' && c.counterType !== 'road_booking')
      ),
    [counters]
  );

  // Counters offered in Start/End/Checklist pickers (prioritize same direction first, plus destination terminals)
  const scopedPickableCounters = useMemo(() => {
    const sameDir = allActiveSorted.filter((c) => c.tripDirection === direction);
    const otherDir = allActiveSorted.filter((c) => c.tripDirection !== direction);
    return [...sameDir, ...otherDir];
  }, [allActiveSorted, direction]);

  const baseAutoPlan = useMemo(() => {
    if (!selectedRoute) {
      const dirCounters = allActiveSorted.filter(
        (c) => c.tripDirection === direction
      );
      const firstMaster =
        dirCounters.find((c) => c.counterType === 'master_booking') ||
        dirCounters[0] ||
        null;
      const lastDest =
        dirCounters.length > 1 ? dirCounters[dirCounters.length - 1] : null;
      return {
        originCounter: firstMaster,
        destinationCounter: lastDest,
        orderedCounters: dirCounters,
      };
    }
    return buildRouteCounterPlan(selectedRoute, counters, routes);
  }, [selectedRoute, counters, routes, allActiveSorted, direction]);

  // Keep local checklist synchronized with resolved route counters whenever route changes
  useEffect(() => {
    if (!selectedRoute) {
      setRouteCounterChecklistIds(null);
      return;
    }
    setRouteCounterChecklistIds(baseAutoPlan.orderedCounters.map((c) => c.id));
  }, [selectedRoute?.id, baseAutoPlan.orderedCounters]);

  const routePlan = useMemo(() => {
    if (!selectedRoute) {
      return baseAutoPlan;
    }

    const activeIdsSet =
      routeCounterChecklistIds !== null
        ? new Set(routeCounterChecklistIds)
        : new Set(baseAutoPlan.orderedCounters.map((c) => c.id));

    const checkedCounters = allActiveSorted.filter(
      (c) => activeIdsSet.has(c.id)
    );

    const customOrigin = overrideOriginId
      ? allActiveSorted.find((c) => c.id === overrideOriginId) || baseAutoPlan.originCounter
      : baseAutoPlan.originCounter && activeIdsSet.has(baseAutoPlan.originCounter.id)
      ? baseAutoPlan.originCounter
      : checkedCounters.find((c) => c.tripDirection === selectedRoute.direction) ||
        checkedCounters[0] ||
        null;

    const customDest = overrideDestId
      ? allActiveSorted.find((c) => c.id === overrideDestId) || baseAutoPlan.destinationCounter
      : baseAutoPlan.destinationCounter &&
        baseAutoPlan.destinationCounter.id !== customOrigin?.id &&
        activeIdsSet.has(baseAutoPlan.destinationCounter.id)
      ? baseAutoPlan.destinationCounter
      : checkedCounters.filter((c) => c.id !== customOrigin?.id).slice(-1)[0] || null;

    // Order strictly: Origin -> checked intermediates (in base plan or serial order) -> Destination
    const seq: Counter[] = [];
    if (customOrigin) seq.push(customOrigin);

    const baseIndexById = new Map(
      baseAutoPlan.orderedCounters.map((c, idx) => [c.id, idx])
    );
    const intermediates = checkedCounters
      .filter((c) => c.id !== customOrigin?.id && c.id !== customDest?.id)
      .sort((a, b) => {
        const ia = baseIndexById.get(a.id);
        const ib = baseIndexById.get(b.id);
        if (ia !== undefined && ib !== undefined) return ia - ib;
        if (ia !== undefined) return -1;
        if (ib !== undefined) return 1;
        return 0;
      });

    for (const c of intermediates) {
      if (!seq.some((x) => x.id === c.id)) {
        seq.push(c);
      }
    }

    if (customDest && !seq.some((x) => x.id === customDest.id)) {
      seq.push(customDest);
    }

    return {
      originCounter: customOrigin,
      destinationCounter: customDest,
      orderedCounters: seq,
    };
  }, [
    selectedRoute,
    baseAutoPlan,
    routeCounterChecklistIds,
    allActiveSorted,
    overrideOriginId,
    overrideDestId,
  ]);

  const [customOrderIds, setCustomOrderIds] = useState<string[]>([]);

  useEffect(() => {
    setCustomOrderIds(routePlan.orderedCounters.map((c) => c.id));
  }, [routePlan.orderedCounters]);

  const orderedCounters = useMemo(() => {
    if (customOrderIds.length === 0) return routePlan.orderedCounters;
    const byId = new Map(routePlan.orderedCounters.map((c) => [c.id, c]));
    const ordered = customOrderIds
      .map((id) => byId.get(id))
      .filter((c): c is Counter => Boolean(c));
    const missing = routePlan.orderedCounters.filter(
      (c) => !customOrderIds.includes(c.id)
    );
    return [...ordered, ...missing];
  }, [routePlan.orderedCounters, customOrderIds]);

  const moveCounterOrder = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= orderedCounters.length) return;
    const nextIds = orderedCounters.map((c) => c.id);
    const [moved] = nextIds.splice(index, 1);
    nextIds.splice(target, 0, moved);
    setCustomOrderIds(nextIds);
  };

  const pinnedCounters = useMemo(
    () => orderedCounters.filter((c) => isCounterGeoPinned(c)),
    [orderedCounters]
  );

  const [computeNonce, setComputeNonce] = useState(0);
  const [routeStatus, setRouteStatus] = useState<{
    loading: boolean;
    error: string | null;
  }>({ loading: false, error: null });
  const [routeSummary, setRouteSummary] = useState<{
    totalDistanceKm: number;
    totalMinutes: number;
  } | null>(null);
  const [computedMetrics, setComputedMetrics] = useState<
    Record<string, CounterComputedMetric>
  >({});

  // Editable draft ETA/Distance per counter (seeded from saved counter metadata or freshly computed)
  const [draftEtas, setDraftEtas] = useState<
    Record<string, { minutes: string; distanceKm: string }>
  >({});
  const [savingEtas, setSavingEtas] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    const initial: Record<string, { minutes: string; distanceKm: string }> = {};
    for (const c of orderedCounters) {
      initial[c.id] = {
        minutes:
          typeof c.estimatedMinutesFromOrigin === 'number'
            ? String(c.estimatedMinutesFromOrigin)
            : '',
        distanceKm:
          typeof c.estimatedDistanceKm === 'number'
            ? String(c.estimatedDistanceKm)
            : '',
      };
    }
    setDraftEtas(initial);
    setComputedMetrics({});
    setRouteSummary(null);
    setSaveFeedback(null);
  }, [orderedCounters]);

  const handleComputed = (
    metricsById: Record<string, CounterComputedMetric>,
    summary: { totalDistanceKm: number; totalMinutes: number }
  ) => {
    setComputedMetrics(metricsById);
    setRouteSummary(summary);
    setDraftEtas((prev) => {
      const next = { ...prev };
      for (const [id, m] of Object.entries(metricsById)) {
        next[id] = {
          minutes: String(m.cumulativeMinutes),
          distanceKm: String(m.cumulativeDistanceKm),
        };
      }
      return next;
    });
  };

  const handleSaveRouteCountersOnly = async () => {
    if (!selectedRoute) return;
    setSavingRouteCounters(true);
    setSaveFeedback(null);
    try {
      const idsToSave = orderedCounters.map((c) => c.id);
      const res = await api.saveRouteCounterAssignments(selectedRoute.id, idsToSave);
      onSavedCounters(res.counters);
      setSaveFeedback({
        type: 'success',
        text: `"${selectedRoute.name}" (${direction}) রুটে ${toBengaliDigits(
          idsToSave.length
        )}টি কাউন্টার স্থায়ীভাবে সেভ হয়েছে।`,
      });
    } catch (err: any) {
      setSaveFeedback({
        type: 'error',
        text: err?.message || 'রুটের কাউন্টার সেভ করা যায়নি।',
      });
    } finally {
      setSavingRouteCounters(false);
    }
  };

  const computeFallbackFromGps = () => {
    const pinned = orderedCounters.filter((c) => isCounterGeoPinned(c));
    if (pinned.length < 2) {
      setSaveFeedback({
        type: 'error',
        text: 'GPS থেকে সময় হিসাব করতে কমপক্ষে ২টি কাউন্টারে (যেমন: ১ম মাস্টার ও গন্তব্য) Lat/Lng সেট থাকতে হবে।',
      });
      return;
    }
    const nextMetrics: Record<string, CounterComputedMetric> = {};
    let cumMins = 0;
    let cumKm = 0;
    pinned.forEach((c, idx) => {
      if (idx === 0) {
        nextMetrics[c.id] = {
          counterId: c.id,
          cumulativeMinutes: 0,
          cumulativeDistanceKm: 0,
          legMinutes: 0,
          legDistanceKm: 0,
        };
        return;
      }
      const prev = pinned[idx - 1];
      const straightKm = haversineDistanceKm(
        Number(prev.lat),
        Number(prev.lng),
        Number(c.lat),
        Number(c.lng)
      );
      const legKm = Number((straightKm * 1.25).toFixed(1));
      const legMins = Math.max(2, Math.round((legKm / 42) * 60));
      cumKm = Number((cumKm + legKm).toFixed(1));
      cumMins += legMins;
      nextMetrics[c.id] = {
        counterId: c.id,
        cumulativeMinutes: cumMins,
        cumulativeDistanceKm: cumKm,
        legMinutes: legMins,
        legDistanceKm: legKm,
      };
    });
    handleComputed(nextMetrics, { totalDistanceKm: cumKm, totalMinutes: cumMins });
    setSaveFeedback({
      type: 'success',
      text: `GPS পিন দূরত্ব অনুযায়ী ${toBengaliDigits(pinned.length)}টি কাউন্টারের আনুমানিক সময় ও কিমি হিসাব করা হয়েছে।`,
    });
  };

  const handleSaveEtas = async () => {
    setSavingEtas(true);
    setSaveFeedback(null);
    try {
      const originCounter = orderedCounters[0];
      const updates: Array<{
        counterId: string;
        estimatedMinutesFromOrigin: number;
        estimatedDistanceKm?: number;
      }> = orderedCounters
        .map((c, idx) => {
          const d = draftEtas[c.id] || { minutes: '', distanceKm: '' };
          let minsVal = d.minutes.trim() !== '' ? Number(d.minutes) : NaN;
          let kmVal = d.distanceKm.trim() !== '' ? Number(d.distanceKm) : NaN;

          if (idx === 0) {
            return {
              counterId: c.id,
              estimatedMinutesFromOrigin: 0,
              estimatedDistanceKm: 0,
            };
          }

          // Auto-fill from GPS Haversine if user left non-origin counter blank or 0
          if (
            (!Number.isFinite(minsVal) || minsVal <= 0) &&
            isCounterGeoPinned(originCounter) &&
            isCounterGeoPinned(c)
          ) {
            const roadKm = Number(
              (
                haversineDistanceKm(
                  Number(originCounter.lat),
                  Number(originCounter.lng),
                  Number(c.lat),
                  Number(c.lng)
                ) * 1.25
              ).toFixed(1)
            );
            if (roadKm > 0) {
              kmVal = Number.isFinite(kmVal) && kmVal > 0 ? kmVal : roadKm;
              minsVal = Math.max(2, Math.round((roadKm / 42) * 60));
            }
          }

          if (!Number.isFinite(minsVal) && !Number.isFinite(kmVal)) {
            return null;
          }

          return {
            counterId: c.id,
            estimatedMinutesFromOrigin: Math.max(0, Math.round(Number(minsVal || 0))),
            estimatedDistanceKm: Math.max(0, Number(Number(kmVal || 0).toFixed(2))),
          };
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item));

      if (updates.length === 0) {
        setSaveFeedback({
          type: 'error',
          text: 'সেভ করার জন্য কমপক্ষে একটি কাউন্টারে আনুমানিক সময় বা GPS দিন।',
        });
        return;
      }

      if (selectedRoute) {
        await api.saveRouteCounterAssignments(
          selectedRoute.id,
          orderedCounters.map((c) => c.id)
        );
      }

      const res = await api.saveCounterGeoEtas(updates);
      onSavedCounters(res.counters);

      let routeKmMsg = '';
      if (
        syncRouteDistance &&
        selectedRoute &&
        routeSummary &&
        routeSummary.totalDistanceKm > 0
      ) {
        const roundedKm = Math.round(routeSummary.totalDistanceKm);
        const routeRes = await api.updateRoute(selectedRoute.id, {
          distanceKm: roundedKm,
        });
        if (routeRes?.route) {
          onSavedRouteDistance?.(routeRes.route);
        }
        routeKmMsg = ` এবং "${selectedRoute.name}" রুটের মোট দূরত্ব ${toBengaliDigits(
          roundedKm
        )} কিমি আপডেট হয়েছে`;
      }

      setSaveFeedback({
        type: 'success',
        text: `${
          selectedRoute
            ? `"${selectedRoute.name}" রুটের `
            : direction === 'UP'
            ? 'আপ (UP) রুটের '
            : 'ডাউন (DOWN) রুটের '
        }${toBengaliDigits(updates.length)}টি কাউন্টারের সময় ও কিমি সেভ হয়েছে${routeKmMsg}!`,
      });
    } catch (err: any) {
      setSaveFeedback({
        type: 'error',
        text: err?.message || 'কাউন্টারের আনুমানিক সময় সেভ করা যায়নি।',
      });
    } finally {
      setSavingEtas(false);
    }
  };

  const originHasGps = isCounterGeoPinned(routePlan.originCounter);
  const destHasGps = isCounterGeoPinned(routePlan.destinationCounter);

  return (
    <div className="space-y-3">
      {/* Header & Route-Matched Origin -> Destination Card */}
      <div className="vms-seatplan-route-card rounded-2xl p-3 space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
              <RouteIcon className="w-4 h-4 text-[#1d4ed8] dark:text-[#00f0ff] shrink-0" />
              <span>
                গুগোল ম্যাপস রুট লাইন, কি.মি. ও আনুমানিক সময় ({direction === 'UP' ? 'আপ' : 'ডাউন'})
              </span>
            </h3>
            <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mt-0.5">
              কাউন্টার সিরিয়াল (0, 1, 2... 10) · পিন করা: {toBengaliDigits(pinnedCounters.length)} /{' '}
              {toBengaliDigits(orderedCounters.length)}টি
              {routeSummary && (
                <span className="ml-2 font-mono text-[#1d4ed8] dark:text-[#5ceeff]">
                  · মোট দূরত্ব: {toBengaliDigits(routeSummary.totalDistanceKm)} কিমি ·{' '}
                  মোট সময়: {toBengaliDigits(routeSummary.totalMinutes)} মিনিট
                </span>
              )}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            {pinnedCounters.length >= 2 && (
              <button
                type="button"
                onClick={computeFallbackFromGps}
                className="vms-bevel-btn min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-extrabold text-emerald-700 dark:text-[#22ff66] inline-flex items-center gap-1.5 cursor-pointer"
                title="GPS Lat/Lng থেকে আনুমানিক কিমি ও সময় পূরণ করুন"
              >
                <Navigation className="w-3.5 h-3.5" />
                <span>GPS থেকে অটো হিসাব</span>
              </button>
            )}
            {pinnedCounters.length >= 2 && GOOGLE_MAPS_API_KEY && (
              <button
                type="button"
                onClick={() => setComputeNonce((n) => n + 1)}
                disabled={routeStatus.loading}
                className="vms-bevel-btn min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-extrabold text-[#1d4ed8] dark:text-[#5ceeff] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RotateCcw
                  className={`w-3.5 h-3.5 ${routeStatus.loading ? 'animate-spin' : ''}`}
                />
                <span>পুনরায় রুট গণনা</span>
              </button>
            )}
            {canManage && (
              <button
                type="button"
                onClick={handleSaveEtas}
                disabled={savingEtas}
                className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#15803d] hover:bg-[#166534] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>
                  {savingEtas ? 'সেভ হচ্ছে...' : 'সময় ও কিমি ডাটাবেইজে সেভ করুন'}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Route Picker + 1st Master Booking Origin & Destination Counter Resolvers */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2 bg-[#f8fafc] dark:bg-[#0d1c36] border border-[#b6c5d8] dark:border-[#2a4575] rounded-xl p-2">
          <div>
            <label className="block text-[10.5px] font-extrabold text-slate-700 dark:text-slate-300 mb-1">
              রুট নির্বাচন (১ম মাস্টার → গন্তব্য)
            </label>
            <select
              value={selectedRouteId}
              onChange={(e) => {
                setSelectedRouteId(e.target.value);
                setOverrideOriginId('');
                setOverrideDestId('');
              }}
              className="w-full h-8 px-2 rounded-lg border border-slate-300 dark:border-[#2a4575] bg-white dark:bg-[#071124] text-xs font-bold text-slate-900 dark:text-white"
            >
              {directionRoutes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.routeNumber ? `রুট #${toBengaliDigits(r.routeNumber)} · ` : ''}
                  {r.name}
                  {r.distanceKm ? ` (${toBengaliDigits(r.distanceKm)} কিমি)` : ''}
                </option>
              ))}
              <option value="ALL">সকল {direction === 'UP' ? 'আপ' : 'ডাউন'} কাউন্টার (সিরিয়াল 0..10)</option>
            </select>
          </div>

          <div>
            <label className="block text-[10.5px] font-extrabold text-emerald-700 dark:text-[#22ff66] mb-1">
              শুরু: ১ম মাস্টার বুকিং কাউন্টার (০ কিমি)
            </label>
            <select
              value={routePlan.originCounter?.id || ''}
              onChange={(e) => {
                const nextId = e.target.value;
                setOverrideOriginId(nextId);
                if (nextId && routeCounterChecklistIds && !routeCounterChecklistIds.includes(nextId)) {
                  setRouteCounterChecklistIds([...routeCounterChecklistIds, nextId]);
                }
              }}
              className="w-full h-8 px-2 rounded-lg border border-emerald-300 dark:border-emerald-700/60 bg-white dark:bg-[#071124] text-xs font-bold text-slate-900 dark:text-white"
            >
              {scopedPickableCounters.map((c) => (
                <option key={c.id} value={c.id}>
                  {formatCounterSerial(c, false)}. {c.name} ({c.code}) [{c.tripDirection}]
                  {c.counterType === 'master_booking' ? ' · মাষ্টার' : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10.5px] font-extrabold text-rose-700 dark:text-rose-300 mb-1">
              শেষ: গন্তব্য কাউন্টার ({selectedRoute?.destination || 'গন্তব্য'})
            </label>
            <select
              value={routePlan.destinationCounter?.id || ''}
              onChange={(e) => {
                const nextId = e.target.value;
                setOverrideDestId(nextId);
                if (nextId && routeCounterChecklistIds && !routeCounterChecklistIds.includes(nextId)) {
                  setRouteCounterChecklistIds([...routeCounterChecklistIds, nextId]);
                }
              }}
              className="w-full h-8 px-2 rounded-lg border border-rose-300 dark:border-rose-700/60 bg-white dark:bg-[#071124] text-xs font-bold text-slate-900 dark:text-white"
            >
              <option value="">-- গন্তব্য কাউন্টার নির্বাচন --</option>
              {scopedPickableCounters
                .filter((c) => c.id !== routePlan.originCounter?.id)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {formatCounterSerial(c, false)}. {c.name} ({c.code}) [{c.tripDirection}]
                  </option>
                ))}
            </select>
          </div>
        </div>

        {/* Strict Route-Only Booking Counters Checklist (UP & DOWN) */}
        {selectedRoute && (
          <div className="bg-[#f8fafc] dark:bg-[#0d1c36] border border-[#b6c5d8] dark:border-[#2a4575] rounded-xl p-2 space-y-1.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="text-[11px] font-extrabold text-slate-800 dark:text-slate-100">
                এই রুটের বুকিং কাউন্টার সমূহ ({toBengaliDigits(orderedCounters.length)}টি নির্বাচিত · শুধু এগুলোর Lat/Lng থেকে কিমি ও সময় গণনা হবে)
              </div>
              {canManage && (
                <button
                  type="button"
                  onClick={handleSaveRouteCountersOnly}
                  disabled={savingRouteCounters}
                  className="px-2.5 py-1 rounded-lg vms-bevel-btn text-[11px] font-extrabold text-[#1d4ed8] dark:text-[#5ceeff] whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  {savingRouteCounters ? 'সেভ হচ্ছে...' : 'রুট কাউন্টার সেভ করুন'}
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {scopedPickableCounters.map((c) => {
                const isChecked = orderedCounters.some((x) => x.id === c.id);
                const pinned = isCounterGeoPinned(c);
                return (
                  <label
                    key={c.id}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer whitespace-nowrap ${
                      isChecked
                        ? 'bg-[#eff6ff] dark:bg-[#15284c] border-[#1d4ed8] dark:border-[#5ceeff] text-[#1e3a8a] dark:text-white'
                        : 'bg-white dark:bg-[#071124] border-slate-200 dark:border-[#2a4575] text-slate-600 dark:text-slate-300 opacity-75'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      disabled={!canManage}
                      onChange={() => {
                        setRouteCounterChecklistIds((prev) => {
                          const base = prev ?? baseAutoPlan.orderedCounters.map((x) => x.id);
                          return base.includes(c.id)
                            ? base.filter((id) => id !== c.id)
                            : [...base, c.id];
                        });
                      }}
                      className="accent-[#1d4ed8]"
                    />
                    <span className="font-mono text-[10px]">{formatCounterSerial(c, false)}.</span>
                    <span>{c.name}</span>
                    <span className="text-[9.5px] font-mono opacity-75">[{c.tripDirection}]</span>
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        pinned ? 'bg-emerald-500' : 'bg-amber-400'
                      }`}
                      title={pinned ? 'GPS সেট আছে' : 'GPS সেট নেই'}
                    />
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {/* Helpful Missing-GPS Alert for Origin / Destination */}
        {selectedRoute && (!routePlan.originCounter || !routePlan.destinationCounter || !originHasGps || !destHasGps) && (
          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-700/60 px-3 py-2 text-[11px] font-bold text-amber-900 dark:text-amber-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" />
            <span>
              {!routePlan.destinationCounter
                ? `"${selectedRoute.destination}" নামের কাউন্টার পাওয়া যায়নি — উপরে ডানদিকে গন্তব্য কাউন্টার নির্বাচন করুন অথবা কাউন্টার পেইজে "${selectedRoute.destination}" নামে কাউন্টার যোগ করুন।`
                : !originHasGps || !destHasGps
                ? `সম্পূর্ণ রুটের লাইন ও কি.মি. গণনার জন্য ${
                    !originHasGps
                      ? `১ম মাস্টার কাউন্টার "${routePlan.originCounter?.name}"`
                      : ''
                  }${!originHasGps && !destHasGps ? ' এবং ' : ''}${
                    !destHasGps
                      ? `গন্তব্য কাউন্টার "${routePlan.destinationCounter?.name}"`
                      : ''
                  }-এ কাউন্টার ব্যবস্থাপনা থেকে Lat/Lng সেট করুন।`
                : ''}
            </span>
          </div>
        )}

        {canManage && selectedRoute && routeSummary && routeSummary.totalDistanceKm > 0 && (
          <label className="inline-flex items-center gap-2 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={syncRouteDistance}
              onChange={(e) => setSyncRouteDistance(e.target.checked)}
              className="rounded border-slate-300 text-[#1d4ed8] focus:ring-[#1d4ed8]"
            />
            <span>
              সেভ করার সময় &ldquo;{selectedRoute.name}&rdquo; রুটের দূরত্ব ({toBengaliDigits(Math.round(routeSummary.totalDistanceKm))} কিমি) অটো-আপডেট করুন
            </span>
          </label>
        )}

        {routeStatus.error && (
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-700/60 px-3 py-2 text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{routeStatus.error}</span>
          </div>
        )}

        {saveFeedback && (
          <div
            className={`rounded-xl px-3 py-2 text-xs font-bold border flex items-center gap-2 ${
              saveFeedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-700/60 text-emerald-700 dark:text-[#22ff66]'
                : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-700/60 text-rose-700 dark:text-rose-300'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{saveFeedback.text}</span>
          </div>
        )}

        {/* Map Display */}
        {GOOGLE_MAPS_API_KEY ? (
          pinnedCounters.length > 0 ? (
            <div className="w-full h-80 sm:h-96 rounded-xl overflow-hidden border border-[#b6c5d8] dark:border-[#2a4575]">
              <APIProvider apiKey={GOOGLE_MAPS_API_KEY} libraries={['marker', 'routes']}>
                <RouteMapCanvasInner
                  pinnedCounters={pinnedCounters}
                  computeNonce={computeNonce}
                  onComputedMetrics={handleComputed}
                  onStatusChange={setRouteStatus}
                />
              </APIProvider>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-[#2a4575] p-6 text-center space-y-1.5">
              <Navigation className="w-7 h-7 mx-auto text-slate-400" />
              <div className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                এই রুটের কাউন্টারগুলোতে এখনো GPS (Lat/Lng) সেট করা হয়নি
              </div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                &ldquo;কাউন্টার ব্যবস্থাপনা&rdquo; পেইজ থেকে কাউন্টার এডিট করে Lat/Lng সেট করলে ১ম মাস্টার কাউন্টার থেকে গন্তব্য পর্যন্ত লাইন, কিমি ও সময় স্বয়ংক্রিয়ভাবে গণনা হবে।
              </p>
            </div>
          )
        ) : (
          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-700/60 p-3 text-xs font-bold text-amber-800 dark:text-amber-300">
            গুগোল ম্যাপস API কী না থাকায় ম্যাপ রেন্ডার হয়নি। নিচের টেবিলে ম্যানুয়ালি আনুমানিক সময় যুক্ত করে সেভ করতে পারেন।
          </div>
        )}
      </div>

      {/* Counter-by-Counter ETA Table (Serial 0, 1, 2, 3 ... 10) */}
      <div className="vms-seatplan-route-card rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="vms-bevel-header text-[11px] font-extrabold text-slate-800 dark:text-slate-100 border-b border-slate-200 dark:border-[#2a4575]">
                <th className="py-2 px-3">সিরিয়াল</th>
                <th className="py-2 px-3">কাউন্টার</th>
                <th className="py-2 px-3">GPS (Lat, Lng)</th>
                <th className="py-2 px-3">ম্যাপস লেগ</th>
                <th className="py-2 px-3">১ম কাউন্টার থেকে সময়</th>
                <th className="py-2 px-3">মোট দূরত্ব (কিমি)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 dark:divide-[#1c335a]">
              {orderedCounters.map((c, idx) => {
                const pinned = isCounterGeoPinned(c);
                const metric = computedMetrics[c.id];
                const d = draftEtas[c.id] || { minutes: '', distanceKm: '' };
                const serialNum = getCounterSerialNumber(c);
                const serialLabel = serialNum !== null ? String(serialNum) : String(idx);
                const isOriginRow = idx === 0;
                const isDestRow = idx === orderedCounters.length - 1 && orderedCounters.length > 1;
                return (
                  <tr
                    key={c.id}
                    className={
                      isOriginRow
                        ? 'bg-emerald-50/50 dark:bg-emerald-950/20'
                        : isDestRow
                        ? 'bg-rose-50/40 dark:bg-rose-950/20'
                        : 'hover:bg-slate-50/80 dark:hover:bg-[#112242]/50'
                    }
                  >
                    <td className="py-2 px-3 font-mono font-extrabold text-slate-700 dark:text-slate-200">
                      <div className="inline-flex items-center gap-1.5">
                        <span className="min-w-[24px] h-6 px-1.5 rounded-md bg-slate-100 dark:bg-[#0b162c] border border-slate-300 dark:border-[#2a4575] inline-flex items-center justify-center text-xs font-extrabold">
                          {serialLabel}
                        </span>
                        {canManage && orderedCounters.length > 1 && (
                          <span className="inline-flex flex-col text-[9px] leading-none">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveCounterOrder(idx, -1)}
                              className="px-1 py-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30 cursor-pointer"
                              title="ক্রমে উপরে নিন"
                            >
                              ▲
                            </button>
                            <button
                              type="button"
                              disabled={idx === orderedCounters.length - 1}
                              onClick={() => moveCounterOrder(idx, 1)}
                              className="px-1 py-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30 cursor-pointer"
                              title="ক্রমে নিচে নিন"
                            >
                              ▼
                            </button>
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2 px-3">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: c.seatColor }}
                        />
                        <span className="font-extrabold text-slate-900 dark:text-white">
                          {c.name}
                        </span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#0b162c] text-slate-600 dark:text-slate-300">
                          {c.code}
                        </span>
                        {isOriginRow && (
                          <span className="text-[9.5px] font-extrabold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-[#22ff66]">
                            ১ম মাস্টার (শুরু)
                          </span>
                        )}
                        {isDestRow && (
                          <span className="text-[9.5px] font-extrabold px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
                            গন্তব্য (শেষ)
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2 px-3 font-mono text-[11px]">
                      {pinned ? (
                        <span className="text-emerald-700 dark:text-[#22ff66] font-bold">
                          {Number(c.lat).toFixed(5)}, {Number(c.lng).toFixed(5)}
                        </span>
                      ) : (
                        <span className="text-amber-700 dark:text-amber-300 font-semibold">
                          সেট করা হয়নি
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-[11px] font-mono text-slate-600 dark:text-slate-300">
                      {metric
                        ? idx === 0
                          ? '১ম মাস্টার (০)'
                          : `+${toBengaliDigits(metric.legMinutes)} মি. · ${toBengaliDigits(
                              metric.legDistanceKm
                            )} কিমি`
                        : '—'}
                    </td>
                    <td className="py-2 px-3">
                      <div className="flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#5ceeff] shrink-0" />
                        <input
                          type="number"
                          min={0}
                          disabled={!canManage}
                          value={d.minutes}
                          onChange={(e) =>
                            setDraftEtas((prev) => ({
                              ...prev,
                              [c.id]: {
                                ...d,
                                minutes: e.target.value,
                              },
                            }))
                          }
                          placeholder="০"
                          className="w-20 h-8 px-2 rounded-lg border border-slate-300 dark:border-[#2a4575] bg-white dark:bg-[#071124] font-mono text-xs font-bold text-slate-900 dark:text-white disabled:opacity-60"
                        />
                        <span className="text-[11px] text-slate-500">মি.</span>
                      </div>
                    </td>
                    <td className="py-2 px-3">
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          step="0.1"
                          min={0}
                          disabled={!canManage}
                          value={d.distanceKm}
                          onChange={(e) =>
                            setDraftEtas((prev) => ({
                              ...prev,
                              [c.id]: {
                                ...d,
                                distanceKm: e.target.value,
                              },
                            }))
                          }
                          placeholder="০"
                          className="w-20 h-8 px-2 rounded-lg border border-slate-300 dark:border-[#2a4575] bg-white dark:bg-[#071124] font-mono text-xs font-bold text-slate-900 dark:text-white disabled:opacity-60"
                        />
                        <span className="text-[11px] text-slate-500">কিমি</span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
