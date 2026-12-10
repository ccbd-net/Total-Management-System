import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
import { api } from '../services/api.ts';
import type { Counter, RouteItem } from '../types/index.ts';
import { formatTaka, toBengaliDigits } from '../utils/formatters.ts';
import { sortRoutesByNumber } from '../utils/routeSort.ts';
import {
  formatCounterSerial,
  getCounterSerialNumber,
  sortCountersBySerial,
} from '../utils/counterSort.ts';
import {
  MapPin,
  Plus,
  RefreshCw,
  Search,
  ArrowRight,
  CheckCircle,
  AlertTriangle,
  X,
  Edit,
  Trash2,
  Navigation,
} from 'lucide-react';

const ROAD_PRESET_COLORS = [
  '#0EA5E9',
  '#10B981',
  '#8B5CF6',
  '#F59E0B',
  '#EC4899',
  '#14B8A6',
  '#F97316',
  '#6366F1',
  '#2563EB',
  '#059669',
];

export const RoutesPage: React.FC = () => {
  const { isMasterAdmin, activeCompanyId, user } = useAuth();
  const [routes, setRoutes] = useState<RouteItem[]>([]);
  const [counters, setCounters] = useState<Counter[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchTerm, setSearchTerm] = useState<string>('');

  // Modal State for Add & Edit
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingRoute, setEditingRoute] = useState<RouteItem | null>(null);
  const [routeNumber, setRouteNumber] = useState<string>('');
  const [origin, setOrigin] = useState<string>('');
  const [destination, setDestination] = useState<string>('');
  const [stopsText, setStopsText] = useState<string>('');
  const [direction, setDirection] = useState<'UP' | 'DOWN'>('UP');
  const [directionFilter, setDirectionFilter] = useState<'ALL' | 'UP' | 'DOWN'>('ALL');
  const [baseFare, setBaseFare] = useState<string>('');
  const [distanceKm, setDistanceKm] = useState<string>('');
  const [selectedCounterIds, setSelectedCounterIds] = useState<string[]>([]);
  const [createRoadCounter, setCreateRoadCounter] = useState<boolean>(false);
  const [roadCounterName, setRoadCounterName] = useState<string>('');
  const [roadCounterNameTouched, setRoadCounterNameTouched] = useState<boolean>(false);
  const [roadCounterCode, setRoadCounterCode] = useState<string>('');
  const [roadCounterCodeTouched, setRoadCounterCodeTouched] = useState<boolean>(false);
  const [roadCounterSerial, setRoadCounterSerial] = useState<string>('');
  const [roadCounterColor, setRoadCounterColor] = useState<string>('#0EA5E9');
  const [savingRoute, setSavingRoute] = useState<boolean>(false);

  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');
  const [deleteTargetRoute, setDeleteTargetRoute] = useState<RouteItem | null>(null);
  const [deletingRoute, setDeletingRoute] = useState<boolean>(false);

  const suggestUniqueRoadCode = (routeNumText: string, dir: 'UP' | 'DOWN') => {
    const cleanNum = routeNumText.replace(/[^0-9]/g, '') || '1';
    const base = `RB${cleanNum}${dir === 'UP' ? 'U' : 'D'}`;
    const used = new Set(counters.map((c) => c.code.toUpperCase()));
    if (!used.has(base)) return base;
    let idx = 2;
    while (used.has(`${base}${idx}`)) idx++;
    return `${base}${idx}`;
  };

  const pickUnusedColor = () => {
    const used = new Set(
      counters.filter((c) => c.status === 'active').map((c) => c.seatColor.toUpperCase())
    );
    return ROAD_PRESET_COLORS.find((col) => !used.has(col.toUpperCase())) || '#0EA5E9';
  };

  const fetchRoutes = async () => {
    setLoading(true);
    try {
      const [res, cntRes] = await Promise.all([
        api.getRoutes(),
        api.getCounters().catch(() => ({ counters: [] as Counter[] })),
      ]);
      setRoutes(sortRoutesByNumber(res.routes || []));
      setCounters(sortCountersBySerial(cntRes.counters || []));
    } catch (err) {
      console.error('Failed to load routes:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRoutes();
  }, []);

  const openAddModal = () => {
    setEditingRoute(null);
    const maxRouteNo = routes.reduce((mx, rt) => {
      const n = Number(rt.routeNumber) || 0;
      return n > mx ? n : mx;
    }, 0);
    const nextRouteNumStr = String(maxRouteNo + 1);
    setRouteNumber(nextRouteNumStr);
    setOrigin('');
    setDestination('');
    setStopsText('');
    setDirection('UP');
    setBaseFare('');
    setDistanceKm('');
    setSelectedCounterIds([]);
    setCreateRoadCounter(false);
    setRoadCounterName('');
    setRoadCounterNameTouched(false);
    setRoadCounterCode(suggestUniqueRoadCode(nextRouteNumStr, 'UP'));
    setRoadCounterCodeTouched(false);
    const numbered = counters
      .map((c) => getCounterSerialNumber(c))
      .filter((n): n is number => n !== null);
    setRoadCounterSerial(String(numbered.length > 0 ? Math.max(...numbered) + 1 : 1));
    setRoadCounterColor(pickUnusedColor());
    setErrorMsg('');
    setIsModalOpen(true);
  };

  const openEditModal = (r: RouteItem) => {
    setEditingRoute(r);
    const rNumStr = r.routeNumber ? String(r.routeNumber) : '';
    setRouteNumber(rNumStr);
    setOrigin(r.origin || '');
    setDestination(r.destination || '');
    setStopsText(Array.isArray(r.intermediateStops) ? r.intermediateStops.join(', ') : '');
    const rDir = r.direction || 'UP';
    setDirection(rDir);
    setBaseFare(r.baseFare ? String(r.baseFare) : '');
    setDistanceKm(r.distanceKm ? String(r.distanceKm) : '');
    const taggedIds = counters
      .filter(
        (c) =>
          c.status === 'active' &&
          !c.isSystemFixed &&
          c.tripDirection === rDir &&
          Array.isArray(c.routeIds) &&
          c.routeIds.includes(r.id)
      )
      .map((c) => c.id);
    setSelectedCounterIds(taggedIds);
    setCreateRoadCounter(false);
    setRoadCounterName(`রোড বুকিং - ${r.origin || ''} - ${r.destination || ''}`.trim());
    setRoadCounterNameTouched(false);
    setRoadCounterCode(suggestUniqueRoadCode(rNumStr, rDir));
    setRoadCounterCodeTouched(false);
    const numbered = counters
      .map((c) => getCounterSerialNumber(c))
      .filter((n): n is number => n !== null);
    setRoadCounterSerial(String(numbered.length > 0 ? Math.max(...numbered) + 1 : 1));
    setRoadCounterColor(pickUnusedColor());
    setErrorMsg('');
    setIsModalOpen(true);
  };

  // Auto-update suggested road booking name & code while untyped
  useEffect(() => {
    if (!isModalOpen || !createRoadCounter) return;
    if (!roadCounterNameTouched) {
      const routePart =
        origin.trim() && destination.trim()
          ? `${origin.trim()} - ${destination.trim()}`
          : origin.trim() || destination.trim() || '';
      setRoadCounterName(
        routePart
          ? `রোড বুকিং (${routePart})`
          : `সুপারভাইজার রোড বুকিং (${direction === 'UP' ? 'আপ' : 'ডাউন'})`
      );
    }
    if (!roadCounterCodeTouched) {
      setRoadCounterCode(suggestUniqueRoadCode(routeNumber, direction));
    }
  }, [
    isModalOpen,
    createRoadCounter,
    origin,
    destination,
    direction,
    routeNumber,
    roadCounterNameTouched,
    roadCounterCodeTouched,
  ]);

  const handleDirectionSelectInModal = (nextDir: 'UP' | 'DOWN') => {
    setDirection(nextDir);
    setSelectedCounterIds((prev) =>
      prev.filter((id) => {
        const c = counters.find((x) => x.id === id);
        return c && c.tripDirection === nextDir;
      })
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (createRoadCounter) {
      const cleanCode = roadCounterCode.trim().toUpperCase();
      const cleanColor = roadCounterColor.trim().toUpperCase();
      if (!roadCounterName.trim() || !cleanCode) {
        setErrorMsg('সুপারভাইজার রোড বুকিং কাউন্টারের নাম এবং ইউনিক কোড দিন।');
        return;
      }
      if (counters.some((c) => c.code.toUpperCase() === cleanCode)) {
        setErrorMsg(`কাউন্টার কোড '${cleanCode}' ইতিমধ্যেই ব্যবহৃত হয়েছে! অন্য কোড দিন।`);
        return;
      }
      if (
        counters.some(
          (c) => c.status === 'active' && c.seatColor.toUpperCase() === cleanColor
        )
      ) {
        setErrorMsg(`সিট রঙ (${cleanColor}) ইতিমধ্যেই অন্য সক্রিয় কাউন্টারে ব্যবহৃত হচ্ছে। ভিন্ন রঙ বেছে নিন।`);
        return;
      }
    }

    setSavingRoute(true);
    try {
      const intermediateStops = stopsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const routeNumVal = routeNumber.trim() && Number(routeNumber) > 0 ? Number(routeNumber) : undefined;
      const fareNum = baseFare.trim() ? Number(baseFare) : undefined;
      const distNum = distanceKm.trim() ? Number(distanceKm) : undefined;
      const finalName = `${origin.trim()} - ${destination.trim()}`;

      let savedRoute: RouteItem;
      if (editingRoute) {
        const res = await api.updateRoute(editingRoute.id, {
          routeNumber: routeNumVal,
          name: finalName,
          origin,
          destination,
          intermediateStops,
          direction,
          baseFare: fareNum,
          distanceKm: distNum,
        });
        savedRoute = res.route;
      } else {
        const res = await api.createRoute({
          routeNumber: routeNumVal,
          name: finalName,
          origin,
          destination,
          intermediateStops,
          direction,
          baseFare: fareNum,
          distanceKm: distNum,
          companyId: activeCompanyId || user?.companyId,
        });
        savedRoute = res.route;
        setEditingRoute(savedRoute);
      }

      const dirAllowedSet = new Set(
        counters
          .filter((c) => c.status === 'active' && !c.isSystemFixed && c.tripDirection === direction)
          .map((c) => c.id)
      );
      const finalCounterIds = selectedCounterIds.filter((id) => dirAllowedSet.has(id));

      let roadCounterMsg = '';
      if (createRoadCounter) {
        const parsedRoadSerial =
          roadCounterSerial.trim() !== '' && !isNaN(Number(roadCounterSerial))
            ? Math.max(0, Math.floor(Number(roadCounterSerial)))
            : undefined;
        const createdCntRes = await api.createCounter({
          name: roadCounterName.trim(),
          code: roadCounterCode.trim().toUpperCase(),
          address: `${finalName} পথিমধ্যে রোড বুকিং`,
          phone: '',
          seatColor: roadCounterColor.trim().toUpperCase() || '#0EA5E9',
          passengerFare: 0,
          commissionPercent: 0,
          counterType: 'road_booking',
          tripDirection: direction,
          routeIds: [savedRoute.id],
          companyId: activeCompanyId || user?.companyId,
          ...(parsedRoadSerial !== undefined ? { serialNumber: parsedRoadSerial } : {}),
        });
        if (createdCntRes?.counter?.id) {
          finalCounterIds.push(createdCntRes.counter.id);
          roadCounterMsg = ` ও "${createdCntRes.counter.name}" রোড কাউন্টার`;
        }
      }

      const hadExistingTags =
        Boolean(editingRoute) &&
        counters.some((c) => Array.isArray(c.routeIds) && c.routeIds.includes(savedRoute.id));
      if (finalCounterIds.length > 0 || hadExistingTags) {
        await api.saveRouteCounterAssignments(savedRoute.id, finalCounterIds);
      }

      setSuccessMsg(
        editingRoute
          ? `রুট "${finalName}"${roadCounterMsg} এর তথ্য সফলভাবে আপডেট হয়েছে!`
          : `নতুন রুট "${finalName}"${roadCounterMsg} সফলভাবে তৈরি হয়েছে!`
      );

      setIsModalOpen(false);
      await fetchRoutes();
    } catch (err: any) {
      setErrorMsg(err.message || 'রুট সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setSavingRoute(false);
    }
  };

  const handleDelete = (r: RouteItem) => {
    setDeleteTargetRoute(r);
    setErrorMsg('');
  };

  const handleConfirmDeleteRoute = async () => {
    if (!deleteTargetRoute) return;
    setDeletingRoute(true);
    setErrorMsg('');
    try {
      await api.deleteRoute(deleteTargetRoute.id);
      setSuccessMsg(`রুট "${deleteTargetRoute.name}" সফলভাবে মুছে ফেলা হয়েছে!`);
      setDeleteTargetRoute(null);
      await fetchRoutes();
    } catch (err: any) {
      setErrorMsg(err.message || 'রুট মোছা ব্যর্থ হয়েছে।');
      setDeleteTargetRoute(null);
    } finally {
      setDeletingRoute(false);
    }
  };

  const filtered = routes.filter((r) => {
    if (directionFilter === 'UP' && r.direction !== 'UP') return false;
    if (directionFilter === 'DOWN' && r.direction !== 'DOWN') return false;
    if (!searchTerm.trim()) return true;
    const term = searchTerm.toLowerCase();
    return (
      String(r.routeNumber || '').includes(term) ||
      toBengaliDigits(r.routeNumber || '').includes(term) ||
      r.name.toLowerCase().includes(term) ||
      r.origin.toLowerCase().includes(term) ||
      r.destination.toLowerCase().includes(term)
    );
  });

  return (
    <div className="space-y-3">
      {/* Compact Header */}
      <div className="vms-seatplan-route-card rounded-xl overflow-hidden">
        <div className="vms-seatplan-route-header px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <MapPin className="w-4 h-4 shrink-0 text-[#0284c7] dark:text-[#5ceeff]" />
            <div className="min-w-0">
              <h2 className="text-xs sm:text-sm font-bold leading-tight truncate text-slate-900 dark:text-white">
                রুট ও স্টপেজ ব্যবস্থাপনা
              </h2>
              <p className="hidden sm:block text-[10px] text-slate-600 dark:text-slate-300 leading-tight truncate">
                বাস চলাচলের প্রধান রুট, মধ্যবর্তী স্টপেজ ও কিমি দূরত্ব
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={fetchRoutes}
              className="p-1.5 vms-bevel-btn rounded-lg transition-colors cursor-pointer"
              title="রিফ্রেশ"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>

            {isMasterAdmin && (
              <button
                type="button"
                onClick={openAddModal}
                className="px-2.5 py-1 vms-seatplan-btn text-[11px] font-extrabold rounded-lg transition-all flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>নতুন রুট</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Messages */}
      {successMsg && (
        <div className="p-2.5 bg-[#eff6ff] text-[#1e3a8a] rounded-xl text-xs font-semibold border border-[#bfdbfe] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4 shrink-0 text-[#1d4ed8]" />
            <span>{successMsg}</span>
          </div>
          <button type="button" onClick={() => setSuccessMsg('')} className="text-slate-500 hover:text-[#1e3a8a]">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="p-2.5 bg-red-50 text-red-700 rounded-xl text-xs font-semibold border border-red-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
            <span>{errorMsg}</span>
          </div>
          <button type="button" onClick={() => setErrorMsg('')} className="text-red-500 hover:text-red-800">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Search Bar & Direction Filter Tabs */}
      <div className="bg-white p-2.5 rounded-xl border border-slate-200 shadow-2xs flex flex-col sm:flex-row items-center gap-2">
        <div className="relative flex-1 w-full">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm ?? ''}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="রুটের নাম, শুরুর স্থান বা গন্তব্য দিয়ে খুঁজুন..."
            className="w-full pl-8 pr-2.5 py-1.5 bg-[#f8fafc] border border-slate-200 rounded-lg text-xs text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
          />
        </div>

        <div className="flex items-center gap-1 vms-tab-group p-0.5 rounded-lg text-[11px] font-bold w-full sm:w-auto shrink-0">
          <button
            type="button"
            onClick={() => setDirectionFilter('ALL')}
            className={`px-2.5 py-1 rounded-md transition-all cursor-pointer flex-1 sm:flex-none text-center ${
              directionFilter === 'ALL' ? 'vms-tab-selected' : 'vms-tab-idle'
            }`}
          >
            সকল ({toBengaliDigits(routes.length)})
          </button>
          <button
            type="button"
            onClick={() => setDirectionFilter('UP')}
            className={`px-2.5 py-1 rounded-md transition-all cursor-pointer flex-1 sm:flex-none text-center ${
              directionFilter === 'UP' ? 'vms-tab-selected' : 'vms-tab-idle'
            }`}
          >
            আপ রুট
          </button>
          <button
            type="button"
            onClick={() => setDirectionFilter('DOWN')}
            className={`px-2.5 py-1 rounded-md transition-all cursor-pointer flex-1 sm:flex-none text-center ${
              directionFilter === 'DOWN' ? 'vms-tab-selected' : 'vms-tab-idle'
            }`}
          >
            ডাউন রুট
          </button>
        </div>
      </div>

      {/* Route Sheet Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {filtered.map((r) => (
          <div
            key={r.id}
            className="vms-seatplan-route-card rounded-xl overflow-hidden flex flex-col justify-between"
          >
            <div>
              {/* Route Title Strip (Matched to CountersPage) */}
              <div className="vms-seatplan-route-header px-3 py-1.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  {r.routeNumber && (
                    <span className="px-1.5 py-0.5 rounded bg-white/75 dark:bg-[#0f1f3d] border border-[#b6c5d8] dark:border-[#496dad] text-[10px] font-black tabular-nums text-slate-900 dark:text-[#ccf8ff] shrink-0">
                      রুট #{toBengaliDigits(r.routeNumber)}
                    </span>
                  )}
                  <h3 className="font-bold text-xs truncate text-slate-900 dark:text-white">
                    {r.origin} - {r.destination}
                  </h3>
                </div>
                <span className="px-1.5 py-0.5 rounded bg-white/75 dark:bg-[#0f1f3d] border border-[#b6c5d8] dark:border-[#496dad] text-[10px] font-bold text-[#0284c7] dark:text-[#5ceeff] shrink-0">
                  {r.direction === 'UP' ? 'আপ রুট' : r.direction === 'DOWN' ? 'ডাউন রুট' : 'উভয় দিক'}
                </span>
              </div>

              {/* Compact Route Info Rows (Excel Sheet Grid Rows) */}
              <div className="divide-y divide-[#b6c5d8] dark:divide-[#4163a1] text-[11px]">
                <div className="px-3 py-1.5 flex items-center justify-between gap-2 bg-[#f1f5f9]">
                  <div className="flex items-center gap-1.5 text-slate-800 font-semibold min-w-0">
                    <span className="truncate">{r.origin}</span>
                    <ArrowRight className="w-3 h-3 text-[#1d4ed8] shrink-0" />
                    <span className="truncate">{r.destination}</span>
                  </div>
                  <div className="text-right shrink-0 flex items-center gap-2">
                    {r.distanceKm && (
                      <span className="text-[10px] text-slate-600 font-bold">
                        {toBengaliDigits(r.distanceKm)} কিমি
                      </span>
                    )}
                    {r.baseFare ? (
                      <span className="text-xs font-black text-[#1d4ed8]">গাড়ি ভাড়া: {formatTaka(r.baseFare)}</span>
                    ) : (
                      <span className="text-[10px] font-bold text-slate-700 bg-[#f8fafc] px-1.5 py-0.5 rounded border border-slate-200">
                        গাড়ি ভাড়া নেই
                      </span>
                    )}
                  </div>
                </div>

                {/* Intermediate Stops */}
                <div className="px-3 py-2 bg-white">
                  <span className="text-[10px] font-bold text-slate-500 block mb-1">
                    মধ্যবর্তী স্টপেজ:
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {r.intermediateStops.length > 0 ? (
                      r.intermediateStops.map((stop, i) => (
                        <span
                          key={i}
                          className="px-2 py-0.5 bg-[#f8fafc] text-slate-800 rounded text-[11px] font-medium border border-slate-200"
                        >
                          {stop}
                        </span>
                      ))
                    ) : (
                      <span className="text-[11px] text-slate-400 italic">নন-স্টপ (বিরতিহীন)</span>
                    )}
                  </div>
                </div>

                {/* Tagged Counters in Serial Order */}
                {(() => {
                  const routeTaggedCounters = sortCountersBySerial(
                    counters.filter(
                      (c) =>
                        c.status === 'active' &&
                        !c.isSystemFixed &&
                        c.tripDirection === r.direction &&
                        Array.isArray(c.routeIds) &&
                        c.routeIds.includes(r.id)
                    )
                  );
                  return (
                    <div className="px-3 py-2 bg-[#f8fafc]">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-[10px] font-bold text-slate-600">
                          ট্যাগকৃত {r.direction === 'UP' ? 'আপ' : 'ডাউন'} কাউন্টার ({toBengaliDigits(routeTaggedCounters.length)}টি):
                        </span>
                      </div>
                      {routeTaggedCounters.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {routeTaggedCounters.map((cnt) => (
                            <span
                              key={cnt.id}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-white text-slate-800 rounded text-[10.5px] font-bold border border-slate-200"
                            >
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: cnt.seatColor }}
                              />
                              {getCounterSerialNumber(cnt) !== null && (
                                <span className="font-mono text-[#1d4ed8]">
                                  {formatCounterSerial(cnt, false)}.
                                </span>
                              )}
                              <span>{cnt.name}</span>
                              {cnt.counterType === 'road_booking' && (
                                <span className="px-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[9px] font-extrabold">
                                  রোড
                                </span>
                              )}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-[10.5px] text-slate-400 italic">
                          কাউন্টার ট্যাগ করা হয়নি (এডিট বা ম্যাপ টুল থেকে যুক্ত করুন)
                        </span>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* Edit / Delete Action Buttons */}
            {isMasterAdmin && (
              <div className="px-3 py-1.5 border-t border-[#b6c5d8] dark:border-[#4163a1] bg-[#f8fafc] flex items-center justify-between gap-1.5">
                <span className="text-[10px] font-bold text-slate-500">
                  ম্যানেজার নিয়ন্ত্রণ
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEditModal(r)}
                    className="px-2 py-1 text-[#0284c7] bg-[#eff6ff] hover:bg-[#dbeafe] border border-[#b6c5d8] rounded-md transition-colors text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Edit className="w-3 h-3" />
                    <span>সম্পাদনা</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(r)}
                    className="px-2 py-1 text-red-600 bg-white hover:bg-red-50 border border-slate-200 rounded-md transition-colors text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>মুছুন</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Add / Edit Route Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-md w-full shadow-2xl border border-[#b6c5d8] flex flex-col max-h-[92dvh] sm:max-h-[88dvh] overflow-hidden">
            <div className="shrink-0 px-4 py-3 vms-seatplan-route-header flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                  {editingRoute ? 'রুট তথ্য সম্পাদনা' : 'নতুন রুট তৈরি করুন'}
                </h3>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                  এখানে নির্ধারিত গাড়ি ভাড়া আপ ও ডাউন ট্রিপ হিসাব সমন্বয়ে যুক্ত হবে (সিট ভাড়ায় নয়)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="flex-1 flex flex-col min-h-0 overflow-hidden">
              <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-3.5 text-slate-900">
                {errorMsg && (
                  <div className="p-3 bg-red-50 text-red-700 text-xs font-semibold rounded-xl border border-red-200 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                {/* Route Direction: UP / DOWN */}
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5">
                    রুটের ট্রিপ দিক (১. আপ রুট / ২. ডাউন রুট) *
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleDirectionSelectInModal('UP')}
                      className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                        direction === 'UP'
                          ? 'bg-[#eff6ff] border-[#1d4ed8] text-slate-900 ring-2 ring-[#1d4ed8]/20 font-bold'
                          : 'bg-[#f8fafc] border-slate-200 text-slate-700 hover:bg-[#eff6ff]/50'
                      }`}
                    >
                      <div className="text-xs font-bold">১. আপ রুট (UP)</div>
                      <div className="text-[10px] text-slate-600 mt-0.5">মাদারীপুর ➔ ঢাকা</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDirectionSelectInModal('DOWN')}
                      className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                        direction === 'DOWN'
                          ? 'bg-[#eff6ff] border-[#1e3a8a] text-slate-900 ring-2 ring-[#1e3a8a]/20 font-bold'
                          : 'bg-[#f8fafc] border-slate-200 text-slate-700 hover:bg-[#eff6ff]/50'
                      }`}
                    >
                      <div className="text-xs font-bold">২. ডাউন রুট (DOWN)</div>
                      <div className="text-[10px] text-slate-600 mt-0.5">ঢাকা ➔ মাদারীপুর</div>
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-1.5">
                    আপ ও ডাউন রুট আলাদা থাকলে সমন্বয়ের সময় রুট জোড়া হয়ে ১টি পূর্ণাঙ্গ ট্রিপের হিসাব পাওয়া যাবে।
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    রুট নং * <span className="text-[10px] font-normal text-slate-500">(শুরুর স্থান ও গন্তব্য থেকেই রুট প্রদর্শিত হবে)</span>
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={routeNumber ?? ''}
                    onChange={(e) => setRouteNumber(e.target.value)}
                    placeholder="যেমন: ১"
                    className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-bold tabular-nums outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                    required
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      শুরুর স্থান (Origin) *
                    </label>
                    <input
                      type="text"
                      value={origin ?? ''}
                      onChange={(e) => setOrigin(e.target.value)}
                      placeholder="মাদারীপুর"
                      className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      গন্তব্য (Destination) *
                    </label>
                    <input
                      type="text"
                      value={destination ?? ''}
                      onChange={(e) => setDestination(e.target.value)}
                      placeholder="ঢাকা (গাবতলী)"
                      className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    মধ্যবর্তী স্টপেজ সমূহ (কমা দিয়ে আলাদা করুন)
                  </label>
                  <textarea
                    rows={2}
                    value={stopsText ?? ''}
                    onChange={(e) => setStopsText(e.target.value)}
                    placeholder="ভাঙ্গা, শিবচর, পদ্মা সেতু টোলপ্লাজা, সায়েদাবাদ"
                    className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      রুটের গাড়ি ভাড়া (৳) <span className="text-slate-400 font-normal">(হিসাব সমন্বয়ের জন্য)</span>
                    </label>
                    <input
                      type="number"
                      value={baseFare ?? ''}
                      onChange={(e) => setBaseFare(e.target.value)}
                      placeholder="গাড়ি ভাড়া লিখুন"
                      className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      দূরত্ব (কিমি)
                    </label>
                    <input
                      type="number"
                      value={distanceKm ?? ''}
                      onChange={(e) => setDistanceKm(e.target.value)}
                      placeholder="যেমন: ৮৫"
                      className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                    />
                  </div>
                </div>
                {/* Route-Tagged Counters Checklist (Strictly UP/DOWN direction in serial order) */}
                {(() => {
                  const dirEligibleCounters = sortCountersBySerial(
                    counters.filter(
                      (c) =>
                        c.status === 'active' &&
                        !c.isSystemFixed &&
                        c.tripDirection === direction
                    )
                  );
                  return (
                    <div className="p-2.5 rounded-xl bg-[#f8fafc] border border-slate-200 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-800">
                          রুটের ট্যাগকৃত {direction === 'UP' ? 'আপ' : 'ডাউন'} কাউন্টার (সিরিয়াল)
                        </span>
                        {dirEligibleCounters.length > 0 && (
                          <div className="flex items-center gap-2 text-[10.5px] font-bold">
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedCounterIds(dirEligibleCounters.map((c) => c.id))
                              }
                              className="text-[#1d4ed8] hover:underline cursor-pointer"
                            >
                              সব টিক
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedCounterIds([])}
                              className="text-slate-500 hover:underline cursor-pointer"
                            >
                              ক্লিয়ার
                            </button>
                          </div>
                        )}
                      </div>
                      <p className="text-[10.5px] text-slate-500 leading-snug">
                        শুধুমাত্র এই রুটের টিক দেওয়া কাউন্টারগুলোই সিট বুকিংয়ের ড্রপডাউনে সিরিয়াল অনুযায়ী দেখাবে।
                      </p>
                      {dirEligibleCounters.length === 0 ? (
                        <div className="text-[11px] text-slate-400 italic py-1">
                          কোনো সক্রিয় {direction === 'UP' ? 'আপ' : 'ডাউন'} কাউন্টার পাওয়া যায়নি।
                        </div>
                      ) : (
                        <div className="max-h-36 overflow-y-auto grid grid-cols-1 gap-1 pt-0.5">
                          {dirEligibleCounters.map((cnt) => {
                            const checked = selectedCounterIds.includes(cnt.id);
                            return (
                              <label
                                key={cnt.id}
                                className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                                  checked
                                    ? 'bg-[#eff6ff] border-[#1d4ed8] text-[#1e3a8a]'
                                    : 'bg-white border-slate-200 text-slate-700'
                                }`}
                              >
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                      setSelectedCounterIds((prev) =>
                                        prev.includes(cnt.id)
                                          ? prev.filter((id) => id !== cnt.id)
                                          : [...prev, cnt.id]
                                      )
                                    }
                                    className="accent-[#1d4ed8] shrink-0"
                                  />
                                  <span
                                    className="w-2.5 h-2.5 rounded-full shrink-0"
                                    style={{ backgroundColor: cnt.seatColor }}
                                  />
                                  {getCounterSerialNumber(cnt) !== null && (
                                    <span className="font-mono text-[#1d4ed8] shrink-0">
                                      {formatCounterSerial(cnt, false)}.
                                    </span>
                                  )}
                                  <span className="truncate">{cnt.name}</span>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  {cnt.counterType === 'road_booking' && (
                                    <span className="px-1 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[9px]">
                                      রোড
                                    </span>
                                  )}
                                  <span className="text-[10px] font-mono text-slate-500">
                                    {cnt.code}
                                  </span>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Supervisor Road Booking Counter Creation Option */}
                <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2">
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={createRoadCounter}
                      onChange={(e) => setCreateRoadCounter(e.target.checked)}
                      className="mt-0.5 accent-emerald-700"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-emerald-900">
                        এই রুটের জন্য সুপারভাইজার রোড বুকিং কাউন্টার তৈরি করুন
                      </div>
                      <div className="text-[10.5px] text-emerald-800/80 leading-snug">
                        চালু করলে এই রুটের সাথে সংযুক্ত একটি আলাদা রোড বুকিং কাউন্টার তৈরি হয়ে বুকিং ও রোড বুকিংয়ে যুক্ত হবে।
                      </div>
                    </div>
                  </label>

                  {createRoadCounter && (
                    <div className="space-y-2 pt-1 border-t border-emerald-200/80">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-800 mb-0.5">
                          রোড বুকিং কাউন্টারের নাম *
                        </label>
                        <input
                          type="text"
                          value={roadCounterName}
                          onChange={(e) => {
                            setRoadCounterNameTouched(true);
                            setRoadCounterName(e.target.value);
                          }}
                          placeholder="যেমন: রোড বুকিং (মাদারীপুর - গুলিস্থান)"
                          className="w-full px-2.5 py-1.5 bg-white border border-emerald-300 rounded-lg text-xs text-slate-900 outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-800 mb-0.5">
                            কোড *
                          </label>
                          <input
                            type="text"
                            value={roadCounterCode}
                            onChange={(e) => {
                              setRoadCounterCodeTouched(true);
                              setRoadCounterCode(e.target.value.toUpperCase());
                            }}
                            placeholder="RB1U"
                            className="w-full px-2 py-1.5 bg-white border border-emerald-300 rounded-lg text-xs font-mono font-bold uppercase text-slate-900 outline-none focus:ring-2 focus:ring-emerald-600"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-800 mb-0.5">
                            সিরিয়াল
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={roadCounterSerial}
                            onChange={(e) => setRoadCounterSerial(e.target.value)}
                            placeholder="9"
                            className="w-full px-2 py-1.5 bg-white border border-emerald-300 rounded-lg text-xs font-mono font-bold text-slate-900 outline-none focus:ring-2 focus:ring-emerald-600"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-800 mb-0.5">
                            সিট রঙ
                          </label>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="color"
                              value={roadCounterColor}
                              onChange={(e) => setRoadCounterColor(e.target.value.toUpperCase())}
                              className="w-8 h-8 p-0.5 border border-emerald-300 rounded-lg bg-white cursor-pointer shrink-0"
                            />
                            <span className="text-[10px] font-mono font-bold text-slate-700 truncate">
                              {roadCounterColor}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="shrink-0 px-4 py-3 bg-[#eff6ff] border-t border-[#bfdbfe] flex items-center justify-end gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  disabled={savingRoute}
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2.5 min-h-[44px] bg-white hover:bg-[#f8fafc] border border-slate-200 text-[#1e3a8a] rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={savingRoute}
                  className="px-5 py-2.5 min-h-[44px] bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-xl text-xs font-bold shadow-md flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle className="w-4 h-4" />
                  <span>
                    {savingRoute
                      ? 'সংরক্ষণ হচ্ছে...'
                      : editingRoute
                      ? 'আপডেট সংরক্ষণ'
                      : 'রুট যুক্ত করুন'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* In-App Delete Route Confirmation Modal */}
      {deleteTargetRoute && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 bg-[#be123c] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-rose-200" />
                <h3 className="text-sm font-black text-white">রুট মুছে ফেলার নিশ্চিতকরণ</h3>
              </div>
              <button
                type="button"
                onClick={() => !deletingRoute && setDeleteTargetRoute(null)}
                className="p-1 text-rose-100 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-2.5 text-slate-900">
              <p className="text-xs font-bold text-slate-800">
                আপনি কি নিশ্চিতভাবে <span className="text-[#be123c]">"{deleteTargetRoute.name}"</span> রুটটি মুছে ফেলতে চান?
              </p>
              <p className="text-[11px] text-slate-600">
                রুট মুছে ফেললেও এই রুটে পূর্বে তৈরি করা ট্রিপ বা বুকিং অক্ষত থাকবে এবং স্বাভাবিক নিয়মে দেখা ও পরিচালনা করা যাবে।
              </p>
            </div>
            <div className="px-4 py-3 bg-[#f8fafc] border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deletingRoute}
                onClick={() => setDeleteTargetRoute(null)}
                className="px-4 py-2 min-h-[40px] bg-white hover:bg-slate-100 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={deletingRoute}
                onClick={handleConfirmDeleteRoute}
                className="px-4 py-2 min-h-[40px] bg-[#be123c] hover:bg-[#9f1239] text-white rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deletingRoute ? 'মুছে ফেলা হচ্ছে...' : 'রুট মুছে ফেলুন'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
