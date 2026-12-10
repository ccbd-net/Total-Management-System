import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
import { api } from '../services/api.ts';
import type { Counter, RouteItem } from '../types/index.ts';
import { formatTaka, toBengaliDigits } from '../utils/formatters.ts';
import {
  formatCounterSerial,
  getCounterSerialNumber,
  sortCountersBySerial,
} from '../utils/counterSort.ts';
import { sortRoutesByNumber } from '../utils/routeSort.ts';
import {
  Building2,
  Plus,
  Search,
  Edit,
  Phone,
  MapPin,
  Users,
  Palette,
  AlertTriangle,
  CheckCircle,
  RefreshCw,
  X,
  Trash2,
  Lock,
  Navigation,
  Clock,
} from 'lucide-react';
import { CounterCoordinatePicker } from '../components/GoogleMapsCounterTools.tsx';

export const CountersPage: React.FC = () => {
  const { isMasterAdmin, activeCompanyId, user } = useAuth();
  const [counters, setCounters] = useState<(Counter & { assignedUsers?: any[] })[]>([]);
  const [routes, setRoutes] = useState<RouteItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchTerm, setSearchTerm] = useState<string>('');

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingCounter, setEditingCounter] = useState<Counter | null>(null);
  const [name, setName] = useState<string>('');
  const [code, setCode] = useState<string>('');
  const [address, setAddress] = useState<string>('');
  const [phone, setPhone] = useState<string>('');
  const [seatColor, setSeatColor] = useState<string>('#2563EB');
  const [passengerFare, setPassengerFare] = useState<string>('');
  const [commissionPercent, setCommissionPercent] = useState<string>('');
  const [counterType, setCounterType] = useState<'master_booking' | 'road_booking'>('road_booking');
  const [tripDirection, setTripDirection] = useState<'UP' | 'DOWN'>('UP');
  const [directionFilter, setDirectionFilter] = useState<'ALL' | 'UP' | 'DOWN'>('ALL');
  const [status, setStatus] = useState<'active' | 'inactive'>('active');
  const [latStr, setLatStr] = useState<string>('');
  const [lngStr, setLngStr] = useState<string>('');
  const [serialNumberStr, setSerialNumberStr] = useState<string>('');
  const [selectedRouteIds, setSelectedRouteIds] = useState<string[]>([]);
  const [showMapPicker, setShowMapPicker] = useState<boolean>(false);

  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<Counter | null>(null);
  const [deletingCounter, setDeletingCounter] = useState<boolean>(false);

  // Popular distinct bus seat colors
  const presetColors = [
    '#2563EB', // Blue
    '#059669', // Emerald
    '#D97706', // Amber
    '#7C3AED', // Purple
    '#DB2777', // Pink
    '#DC2626', // Red
    '#0891B2', // Cyan
    '#4F46E5', // Indigo
    '#EA580C', // Orange
    '#0D9488', // Teal
  ];

  const fetchCounters = async () => {
    setLoading(true);
    try {
      const [cntRes, routeRes] = await Promise.all([
        api.getCounters(),
        api.getRoutes().catch(() => ({ routes: [] })),
      ]);
      setCounters(cntRes.counters);
      setRoutes(sortRoutesByNumber(routeRes.routes || []));
    } catch (err) {
      console.error('Failed to load counters:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCounters();
  }, []);

  const openAddModal = () => {
    setEditingCounter(null);
    setName('');
    setCode('');
    setAddress('');
    setPhone('');
    setPassengerFare('');
    setCommissionPercent('');
    setCounterType('road_booking');
    setTripDirection('UP');
    // Pick an unused preset color if available
    const usedColors = new Set(counters.filter((c) => c.status === 'active').map((c) => c.seatColor.toUpperCase()));
    const available = presetColors.find((c) => !usedColors.has(c.toUpperCase())) || '#2563EB';
    setSeatColor(available);
    setStatus('active');
    const numbered = counters
      .map((c) => getCounterSerialNumber(c))
      .filter((n): n is number => n !== null);
    const nextSerial = numbered.length > 0 ? Math.max(...numbered) + 1 : 0;
    setSerialNumberStr(String(nextSerial));
    setSelectedRouteIds([]);
    setLatStr('');
    setLngStr('');
    setShowMapPicker(false);
    setErrorMsg('');
    setIsModalOpen(true);
  };

  const openEditModal = (c: Counter) => {
    setEditingCounter(c);
    setName(c.name || '');
    setCode(c.code || '');
    setAddress(c.address || '');
    setPhone(c.phone || '');
    setPassengerFare(c.passengerFare !== undefined && c.passengerFare > 0 ? String(c.passengerFare) : '');
    setCommissionPercent(
      c.commissionPercent !== undefined && c.commissionPercent > 0 ? String(c.commissionPercent) : ''
    );
    setSeatColor(c.seatColor || '#2563EB');
    setCounterType(c.counterType || 'road_booking');
    setTripDirection(c.tripDirection === 'DOWN' ? 'DOWN' : 'UP');
    setStatus(c.status || 'active');
    const sn = getCounterSerialNumber(c);
    setSerialNumberStr(sn !== null ? String(sn) : '');
    setSelectedRouteIds(Array.isArray(c.routeIds) ? c.routeIds : []);
    const hasCoords = typeof c.lat === 'number' && typeof c.lng === 'number';
    setLatStr(hasCoords ? String(c.lat) : '');
    setLngStr(hasCoords ? String(c.lng) : '');
    setShowMapPicker(hasCoords);
    setErrorMsg('');
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const parsedPassengerFare = passengerFare.trim() ? Math.max(0, Math.round(Number(passengerFare) || 0)) : 0;
    const parsedCommissionPercent = commissionPercent.trim()
      ? Math.min(100, Math.max(0, Number(commissionPercent) || 0))
      : 0;

    const cleanLat = latStr.trim();
    const cleanLng = lngStr.trim();
    let parsedLat: number | undefined;
    let parsedLng: number | undefined;
    let clearCoords = false;

    if (cleanLat !== '' || cleanLng !== '') {
      const latNum = Number(cleanLat);
      const lngNum = Number(cleanLng);
      if (
        cleanLat === '' ||
        cleanLng === '' ||
        !Number.isFinite(latNum) ||
        !Number.isFinite(lngNum) ||
        latNum < -90 ||
        latNum > 90 ||
        lngNum < -180 ||
        lngNum > 180
      ) {
        setErrorMsg('সঠিক Latitude (-90 থেকে 90) এবং Longitude (-180 থেকে 180) দিন অথবা দুটোই ফাঁকা রাখুন।');
        return;
      }
      parsedLat = latNum;
      parsedLng = lngNum;
    } else if (editingCounter && typeof editingCounter.lat === 'number' && typeof editingCounter.lng === 'number') {
      clearCoords = true;
    }

    const cleanSerial = serialNumberStr.trim();
    const parsedSerial =
      cleanSerial !== '' && !isNaN(Number(cleanSerial))
        ? Math.max(0, Math.floor(Number(cleanSerial)))
        : undefined;

    try {
      if (editingCounter) {
        await api.updateCounter(editingCounter.id, {
          name,
          code,
          address,
          phone,
          seatColor,
          passengerFare: parsedPassengerFare,
          commissionPercent: parsedCommissionPercent,
          counterType,
          tripDirection,
          status,
          serialNumber: parsedSerial !== undefined ? parsedSerial : (null as any),
          routeIds: selectedRouteIds,
          ...(parsedLat !== undefined && parsedLng !== undefined ? { lat: parsedLat, lng: parsedLng } : {}),
          ...(clearCoords ? { clearCoords: true } : {}),
        });
        setSuccessMsg(`কাউন্টার "${name}" এর তথ্য সফলভাবে আপডেট হয়েছে!`);
      } else {
        await api.createCounter({
          name,
          code,
          address,
          phone,
          seatColor,
          passengerFare: parsedPassengerFare,
          commissionPercent: parsedCommissionPercent,
          counterType,
          tripDirection,
          routeIds: selectedRouteIds,
          companyId: activeCompanyId || user?.companyId,
          ...(parsedSerial !== undefined ? { serialNumber: parsedSerial } : {}),
          ...(parsedLat !== undefined && parsedLng !== undefined ? { lat: parsedLat, lng: parsedLng } : {}),
        });
        setSuccessMsg(`নতুন কাউন্টার "${name}" সফলভাবে যুক্ত হয়েছে!`);
      }
      setIsModalOpen(false);
      await fetchCounters();
    } catch (err: any) {
      setErrorMsg(err.message || 'কাউন্টার সংরক্ষণ ব্যর্থ হয়েছে।');
    }
  };

  const handleDeleteCounter = (cnt: Counter) => {
    if (cnt.isSystemFixed) {
      setErrorMsg('স্থায়ী রোড বুকিং কাউন্টার মুছে ফেলা যাবে না।');
      return;
    }
    setErrorMsg('');
    setSuccessMsg('');
    setConfirmDeleteTarget(cnt);
  };

  const confirmDeleteCounterAction = async () => {
    if (!confirmDeleteTarget) return;
    setDeletingCounter(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await api.deleteCounter(confirmDeleteTarget.id);
      setSuccessMsg(`কাউন্টার "${confirmDeleteTarget.name}" সফলভাবে মুছে ফেলা হয়েছে!`);
      setConfirmDeleteTarget(null);
      await fetchCounters();
    } catch (err: any) {
      setErrorMsg(err.message || 'কাউন্টার মুছে ফেলা ব্যর্থ হয়েছে।');
    } finally {
      setDeletingCounter(false);
    }
  };

  const filteredCounters = sortCountersBySerial(
    counters.filter((c) => {
      if (directionFilter === 'UP' && c.tripDirection !== 'UP') return false;
      if (directionFilter === 'DOWN' && c.tripDirection !== 'DOWN') return false;
      if (!searchTerm.trim()) return true;
      const term = searchTerm.toLowerCase();
      return (
        c.name.toLowerCase().includes(term) ||
        c.code.toLowerCase().includes(term) ||
        c.address.toLowerCase().includes(term) ||
        c.phone.includes(term) ||
        formatCounterSerial(c, false).includes(term)
      );
    })
  );

  return (
    <div className="space-y-3">
      {/* Compact Header */}
      <div className="vms-seatplan-route-card rounded-xl overflow-hidden">
        <div className="vms-seatplan-route-header px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Building2 className="w-4 h-4 shrink-0 text-[#0284c7] dark:text-[#5ceeff]" />
            <div className="min-w-0">
              <h2 className="text-xs sm:text-sm font-bold leading-tight truncate text-slate-900 dark:text-white">
                কাউন্টার ব্যবস্থাপনা ও আপ/ডাউন ট্রিপ নির্ধারণ
              </h2>
              <p className="hidden sm:block text-[10px] text-slate-600 dark:text-slate-300 leading-tight truncate">
                আপ বা ডাউন ট্রিপ ক্যাটাগরি এবং স্বতন্ত্র সিট কালার প্যালেট পরিচালনা
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={fetchCounters}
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
                <span>নতুন কাউন্টার</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Messages */}
      {successMsg && (
        <div className="p-2.5 bg-[#eff6ff] text-[#1e3a8a] rounded-xl text-xs font-semibold border border-[#bfdbfe] flex items-center gap-2">
          <CheckCircle className="w-4 h-4 shrink-0 text-[#1d4ed8]" />
          <span>{successMsg}</span>
        </div>
      )}
      {errorMsg && !isModalOpen && (
        <div className="p-2.5 bg-red-50 text-red-700 rounded-xl text-xs font-semibold border border-red-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Compact Search Input and Direction Filter Tabs */}
      <div className="bg-white p-2.5 rounded-xl border border-slate-200 shadow-2xs flex flex-col sm:flex-row items-center gap-2">
        <div className="relative flex-1 w-full">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
            <Search className="w-3.5 h-3.5" />
          </div>
          <input
            type="text"
            value={searchTerm ?? ''}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="কাউন্টারের নাম, কোড বা অবস্থান দিয়ে অনুসন্ধান করুন..."
            className="w-full pl-8 pr-3 py-1.5 bg-[#f8fafc] border border-slate-200 rounded-lg text-xs text-slate-900 focus:ring-2 focus:ring-[#1d4ed8] focus:bg-white outline-none"
          />
        </div>

        {/* Direction Filter Tabs */}
        <div className="flex items-center gap-1 vms-tab-group p-0.5 rounded-lg text-[11px] font-bold w-full sm:w-auto shrink-0 overflow-x-auto">
          <button
            type="button"
            onClick={() => setDirectionFilter('ALL')}
            className={`px-2.5 py-1 rounded-md transition-all cursor-pointer flex-1 sm:flex-none text-center whitespace-nowrap shrink-0 ${
              directionFilter === 'ALL' ? 'vms-tab-selected' : 'vms-tab-idle'
            }`}
          >
            সকল ({toBengaliDigits(counters.length)})
          </button>
          <button
            type="button"
            onClick={() => setDirectionFilter('UP')}
            className={`px-2.5 py-1 rounded-md transition-all cursor-pointer flex-1 sm:flex-none text-center whitespace-nowrap shrink-0 ${
              directionFilter === 'UP' ? 'vms-tab-selected' : 'vms-tab-idle'
            }`}
          >
            আপ কাউন্টার
          </button>
          <button
            type="button"
            onClick={() => setDirectionFilter('DOWN')}
            className={`px-2.5 py-1 rounded-md transition-all cursor-pointer flex-1 sm:flex-none text-center whitespace-nowrap shrink-0 ${
              directionFilter === 'DOWN' ? 'vms-tab-selected' : 'vms-tab-idle'
            }`}
          >
            ডাউন কাউন্টার
          </button>
        </div>
      </div>

      {/* Counter Excel Sheet Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {filteredCounters.length === 0 ? (
          <div className="col-span-full py-10 text-center bg-white rounded-xl border border-slate-200 text-xs text-slate-500">
            কোনো কাউন্টার পাওয়া যায়নি।
          </div>
        ) : (
          filteredCounters.map((cnt) => (
            <div
              key={cnt.id}
              className="vms-seatplan-route-card rounded-xl overflow-hidden flex flex-col justify-between"
            >
              <div>
                {/* Top Strip with Counter Seat Color Swatch (Seat-Plan Matched) */}
                <div className="vms-seatplan-route-header px-3 py-1.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-4 h-4 rounded border border-white/80 shrink-0 shadow-2xs"
                      style={{ backgroundColor: cnt.seatColor }}
                    />
                    {getCounterSerialNumber(cnt) !== null && (
                      <span className="min-w-[20px] h-5 px-1.5 rounded bg-[#eff6ff] dark:bg-[#0f1f3d] border border-[#bfdbfe] dark:border-[#496dad] text-[10px] font-mono font-extrabold text-[#1d4ed8] dark:text-[#5ceeff] inline-flex items-center justify-center shrink-0">
                        {formatCounterSerial(cnt, false)}
                      </span>
                    )}
                    <h3 className="font-bold text-xs truncate text-slate-900 dark:text-white">{cnt.name}</h3>
                    {cnt.isSystemFixed && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 text-[9px] font-extrabold text-[#15803d] dark:text-[#22ff66] shrink-0">
                        <Lock className="w-2.5 h-2.5" />
                        <span>স্থায়ী</span>
                      </span>
                    )}
                  </div>
                  <span className="px-1.5 py-0.5 rounded bg-white/75 dark:bg-[#0f1f3d] border border-[#b6c5d8] dark:border-[#496dad] text-[10px] font-mono font-bold text-slate-900 dark:text-[#ccf8ff] shrink-0">
                    {cnt.code}
                  </span>
                </div>

                {/* Excel Sheet Rows */}
                <div className="divide-y divide-[#b6c5d8] dark:divide-[#4163a1] text-[11px]">
                  <div className="px-3 py-1.5 flex items-center justify-between gap-2 bg-[#f1f5f9]">
                    <span className="font-bold text-slate-700">
                      {cnt.tripDirection === 'UP'
                        ? 'আপ ট্রিপ'
                        : cnt.tripDirection === 'DOWN'
                        ? 'ডাউন ট্রিপ'
                        : 'উভয় ট্রিপ'}{' '}
                      · {cnt.counterType === 'master_booking' ? 'মাষ্টার' : 'রোড'}
                    </span>
                    <span
                      className={`px-1.5 py-0.2 rounded text-[10px] font-bold ${
                        cnt.status === 'active'
                          ? 'bg-[#eff6ff] text-[#1d4ed8] border border-[#bfdbfe]'
                          : 'bg-[#f8fafc] text-slate-600 border border-slate-200'
                      }`}
                    >
                      {cnt.status === 'active' ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
                    </span>
                  </div>

                  <div className="px-3 py-1.5 flex items-start gap-1.5 text-slate-700 bg-white">
                    <MapPin className="w-3.5 h-3.5 shrink-0 text-[#1d4ed8] mt-0.5" />
                    <span className="line-clamp-1">{cnt.address || 'ঠিকানা দেওয়া হয়নি'}</span>
                  </div>

                  <div className="px-3 py-1.5 flex items-center justify-between text-slate-700 bg-[#f1f5f9]">
                    <span className="flex items-center gap-1.5 font-mono">
                      <Phone className="w-3 h-3 text-[#1d4ed8]" />
                      <span>{cnt.phone || 'ফোন নেই'}</span>
                    </span>
                    <span className="font-bold text-slate-800">
                      অপারেটর: {toBengaliDigits(cnt.assignedUsers?.length || 0)} জন
                    </span>
                  </div>

                  <div className="px-3 py-1.5 flex items-center justify-between bg-white">
                    <span className="text-slate-600">সিট রঙ:</span>
                    <div className="flex items-center gap-1.5">
                      <span
                        className="w-3.5 h-3.5 rounded border border-slate-200"
                        style={{ backgroundColor: cnt.seatColor }}
                      />
                      <span className="font-mono font-bold text-slate-800">{cnt.seatColor}</span>
                    </div>
                  </div>

                  <div className="px-3 py-1.5 flex items-center justify-between bg-[#f1f5f9]">
                    <span className="text-slate-700 font-semibold">
                      যাত্রী ভাড়া: {cnt.passengerFare && cnt.passengerFare > 0 ? formatTaka(cnt.passengerFare) : 'নির্ধারিত নয়'}
                    </span>
                    <span className="font-bold text-[#1d4ed8]">
                      কমিশন: {toBengaliDigits(cnt.commissionPercent || 0)}%
                    </span>
                  </div>

                  <div className="px-3 py-1.5 flex items-center justify-between gap-2 bg-white text-[10.5px]">
                    {typeof cnt.lat === 'number' && typeof cnt.lng === 'number' ? (
                      <span className="inline-flex items-center gap-1 font-mono font-bold text-emerald-700">
                        <Navigation className="w-3 h-3 shrink-0" />
                        <span>
                          GPS: {cnt.lat.toFixed(4)}, {cnt.lng.toFixed(4)}
                        </span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-400">
                        <Navigation className="w-3 h-3 shrink-0" />
                        <span>GPS সেট করা হয়নি</span>
                      </span>
                    )}
                    {typeof cnt.estimatedMinutesFromOrigin === 'number' && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#eff6ff] border border-[#bfdbfe] text-[#1d4ed8] font-mono font-extrabold">
                        <Clock className="w-2.5 h-2.5" />
                        +{toBengaliDigits(cnt.estimatedMinutesFromOrigin)} মি.
                      </span>
                    )}
                  </div>

                  {!cnt.isSystemFixed && Array.isArray(cnt.routeIds) && cnt.routeIds.length > 0 && (
                    <div className="px-3 py-1 bg-[#f8fafc] flex items-center gap-1 flex-wrap text-[10px]">
                      <span className="font-bold text-slate-500">রুট:</span>
                      {cnt.routeIds.map((rid) => {
                        const r = routes.find((rt) => rt.id === rid);
                        if (!r) return null;
                        return (
                          <span
                            key={rid}
                            className="px-1.5 py-0.5 rounded bg-[#eff6ff] border border-[#bfdbfe] text-[#1e3a8a] font-bold"
                          >
                            {r.routeNumber ? `#${toBengaliDigits(r.routeNumber)} ` : ''}
                            {r.name}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Actions */}
              {isMasterAdmin && (
                <div className="px-3 py-1.5 border-t border-[#b6c5d8] dark:border-[#4163a1] bg-[#f8fafc] flex items-center justify-between gap-1.5">
                  {cnt.isSystemFixed ? (
                    <span className="text-[10px] font-bold text-slate-500 flex items-center gap-1">
                      <Lock className="w-3 h-3 text-[#15803d]" />
                      <span>সিস্টেম স্থায়ী কাউন্টার</span>
                    </span>
                  ) : (
                    <span />
                  )}
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditModal(cnt)}
                      className="px-2 py-1 text-[#0284c7] bg-[#eff6ff] hover:bg-[#dbeafe] border border-[#b6c5d8] rounded-md transition-colors text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      title="সম্পাদনা"
                    >
                      <Edit className="w-3 h-3" />
                      <span>এডিট</span>
                    </button>
                    {!cnt.isSystemFixed && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCounter(cnt)}
                        className="px-2 py-1 text-red-600 bg-white hover:bg-red-50 border border-slate-200 rounded-md transition-colors text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        title="মুছে ফেলুন"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>ডিলিট</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Add / Edit Counter Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-md w-full shadow-2xl border border-[#b6c5d8] flex flex-col max-h-[92dvh] sm:max-h-[88dvh] overflow-hidden">
            <div className="shrink-0 px-4 py-3 vms-seatplan-route-header flex items-center justify-between gap-2">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                {editingCounter ? 'কাউন্টার সম্পাদনা' : 'নতুন কাউন্টার তৈরি'}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10 rounded-lg cursor-pointer"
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

                {editingCounter?.isSystemFixed && (
                  <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-[11px] font-bold text-[#15803d] flex items-center gap-2">
                    <Lock className="w-4 h-4 shrink-0" />
                    <span>
                      এটি সিস্টেমের স্থায়ী রোড বুকিং কাউন্টার। এর নাম, ধরন, ট্রিপ দিক ও সক্রিয় অবস্থা লক করা আছে; তবে রঙ, ভাড়া ও কমিশন পরিবর্তন করা যাবে।
                    </span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5">
                    কাউন্টারের ধরণ (Counter Category) *
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={Boolean(editingCounter?.isSystemFixed)}
                      onClick={() => setCounterType('master_booking')}
                      className={`p-3 rounded-xl border text-left transition-all ${
                        editingCounter?.isSystemFixed ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                      } ${
                        counterType === 'master_booking'
                          ? 'bg-[#eff6ff] border-[#1d4ed8] text-slate-900 ring-2 ring-[#1d4ed8]/20'
                          : 'bg-[#f8fafc] border-slate-200 text-slate-700 hover:bg-[#eff6ff]/50'
                      }`}
                    >
                      <div className="text-xs font-bold flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#1d4ed8] shrink-0" />
                        <span>মাষ্টার বুকিং কাউন্টার</span>
                      </div>
                      <div className="text-[11px] text-slate-600 mt-1 leading-snug">
                        ট্রিপ শিডিউল তৈরি, এডিট ও ডিলিট করতে পারবে + সিট বুকিং।
                      </div>
                    </button>

                    <button
                      type="button"
                      disabled={Boolean(editingCounter?.isSystemFixed)}
                      onClick={() => setCounterType('road_booking')}
                      className={`p-3 rounded-xl border text-left transition-all ${
                        editingCounter?.isSystemFixed ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                      } ${
                        counterType === 'road_booking'
                          ? 'bg-[#eff6ff] border-[#1e3a8a] text-slate-900 ring-2 ring-[#1e3a8a]/20'
                          : 'bg-[#f8fafc] border-slate-200 text-slate-700 hover:bg-[#eff6ff]/50'
                      }`}
                    >
                      <div className="text-xs font-bold flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#1e3a8a] shrink-0" />
                        <span>রোড বুকিং কাউন্টার</span>
                      </div>
                      <div className="text-[11px] text-slate-600 mt-1 leading-snug">
                        সুপারভাইজার / পথিমধ্যে যাত্রী ও রোড বুকিং।
                      </div>
                    </button>
                  </div>
                </div>

                {/* Trip Direction: UP / DOWN */}
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5">
                    কাউন্টার ট্রিপ ধরন (১. আপ কাউন্টার / ২. ডাউন কাউন্টার) *
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={Boolean(editingCounter?.isSystemFixed)}
                      onClick={() => setTripDirection('UP')}
                      className={`p-2.5 rounded-xl border text-center transition-all ${
                        editingCounter?.isSystemFixed ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                      } ${
                        tripDirection === 'UP'
                          ? 'bg-[#eff6ff] border-[#1d4ed8] text-slate-900 ring-2 ring-[#1d4ed8]/20 font-bold'
                          : 'bg-[#f8fafc] border-slate-200 text-slate-700 hover:bg-[#eff6ff]/50'
                      }`}
                    >
                      <div className="text-xs font-bold">১. আপ কাউন্টার (UP)</div>
                      <div className="text-[10px] text-slate-600 mt-0.5">মাদারীপুর / প্রান্তিক পয়েন্ট</div>
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(editingCounter?.isSystemFixed)}
                      onClick={() => setTripDirection('DOWN')}
                      className={`p-2.5 rounded-xl border text-center transition-all ${
                        editingCounter?.isSystemFixed ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                      } ${
                        tripDirection === 'DOWN'
                          ? 'bg-[#eff6ff] border-[#1e3a8a] text-slate-900 ring-2 ring-[#1e3a8a]/20 font-bold'
                          : 'bg-[#f8fafc] border-slate-200 text-slate-700 hover:bg-[#eff6ff]/50'
                      }`}
                    >
                      <div className="text-xs font-bold">২. ডাউন কাউন্টার (DOWN)</div>
                      <div className="text-[10px] text-slate-600 mt-0.5">ঢাকা / গন্তব্য পয়েন্ট</div>
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-1.5">
                    আপ কাউন্টার কেবল আপ ট্রিপে এবং ডাউন কাউন্টার কেবল ডাউন ট্রিপে বুকিং করতে পারবে — কোনো মিশ্রণ ঘটবে না।
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    কাউন্টারের নাম *
                  </label>
                  <input
                    type="text"
                    value={name ?? ''}
                    disabled={Boolean(editingCounter?.isSystemFixed)}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="যেমন: মাদারীপুর নতুন বাস টার্মিনাল কাউন্টার"
                    className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8] disabled:opacity-65 disabled:cursor-not-allowed"
                    required
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      কাউন্টার সিরিয়াল নং (0, 1, 2... 10)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={serialNumberStr ?? ''}
                      onChange={(e) => setSerialNumberStr(e.target.value)}
                      placeholder="0, 1, 2, 3 ... 10"
                      className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-mono font-bold outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      ইউনিক কাউন্টার কোড *
                    </label>
                    <input
                      type="text"
                      value={code ?? ''}
                      onChange={(e) => setCode(e.target.value.toUpperCase())}
                      placeholder="যেমন: CPM0, CPM1, CPM2"
                      className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-mono font-bold uppercase outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    কাউন্টার ঠিকানা
                  </label>
                  <input
                    type="text"
                    value={address ?? ''}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="ঠিকানা ও ল্যান্ডমার্ক"
                    className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    যোগাযোগ ফোন নম্বর
                  </label>
                  <input
                    type="tel"
                    value={phone ?? ''}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="০১৭xxxxxxxx"
                    className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      যাত্রী ভাড়া (৳ / সিট)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={passengerFare ?? ''}
                      onChange={(e) => setPassengerFare(e.target.value)}
                      placeholder="যেমন: ৫০০"
                      className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-bold tabular-nums outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      কাউন্টার কমিশন (%)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      value={commissionPercent ?? ''}
                      onChange={(e) => setCommissionPercent(e.target.value)}
                      placeholder="যেমন: ১০"
                      className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-bold tabular-nums outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 -mt-1.5">
                  টিকিটে যাত্রীর প্রদানকৃত ভাড়া দেখাবে এবং ডাটাবেইজ/হিসাবে কমিশন (%) বাদ দিয়ে নিট টাকা যুক্ত হবে।
                </p>

                {/* Unique Seat Color Selector */}
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5 flex items-center justify-between">
                    <span>অনন্য সিট কালার (Seat Color Picker) *</span>
                    <span className="text-[10px] text-slate-500">প্রতিটি সক্রিয় কাউন্টারের রঙ ভিন্ন হতে হবে</span>
                  </label>

                  {/* Preset circles */}
                  <div className="flex flex-wrap gap-2 mb-2">
                    {presetColors.map((color) => {
                      const isSelected = seatColor.toUpperCase() === color.toUpperCase();
                      return (
                        <button
                          key={color}
                          type="button"
                          onClick={() => setSeatColor(color)}
                          className={`w-6 h-6 rounded-full shadow-xs transition-transform cursor-pointer ${
                            isSelected ? 'scale-125 ring-2 ring-[#1d4ed8]' : 'hover:scale-110'
                          }`}
                          style={{ backgroundColor: color }}
                        />
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-3">
                    <input
                      type="color"
                      value={seatColor ?? '#2563EB'}
                      onChange={(e) => setSeatColor(e.target.value.toUpperCase())}
                      className="w-10 h-9 p-0.5 border border-slate-200 rounded-lg cursor-pointer bg-white"
                    />
                    <input
                      type="text"
                      value={seatColor ?? '#2563EB'}
                      onChange={(e) => setSeatColor(e.target.value.toUpperCase())}
                      className="px-3 py-1.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-mono font-bold uppercase outline-none"
                      required
                    />
                  </div>
                </div>

                {/* Specific Route Binding (prevents mixing UP/DOWN counters across routes in Maps) */}
                {!editingCounter?.isSystemFixed && routes.length > 0 && (
                  <div className="p-2.5 rounded-xl bg-[#f8fafc] border border-slate-200 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800">
                        নির্দিষ্ট রুট সংযোগ (ঐচ্ছিক · রুট অনুযায়ী গুগোল ম্যাপস)
                      </span>
                      {selectedRouteIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedRouteIds([])}
                          className="text-[10.5px] font-bold text-[#1d4ed8] hover:underline cursor-pointer"
                        >
                          সব ক্লিয়ার
                        </button>
                      )}
                    </div>
                    <p className="text-[10.5px] text-slate-500 leading-snug">
                      এই কাউন্টার যে নির্দিষ্ট আপ বা ডাউন রুটে পড়ে সেগুলো টিক দিন। এতে ভিন্ন রুটের দূরত্ব ও সময় এলোমেলো হবে না।
                    </p>
                    <div className="max-h-36 overflow-y-auto grid grid-cols-1 gap-1 pt-0.5">
                      {routes
                        .filter(
                          (r) =>
                            r.status === 'active' &&
                            (r.direction === tripDirection || selectedRouteIds.includes(r.id))
                        )
                        .map((r) => {
                          const checked = selectedRouteIds.includes(r.id);
                          return (
                            <label
                              key={r.id}
                              className={`flex items-center gap-2 px-2 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                                checked
                                  ? 'bg-[#eff6ff] border-[#1d4ed8] text-[#1e3a8a]'
                                  : 'bg-white border-slate-200 text-slate-700'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setSelectedRouteIds((prev) =>
                                    prev.includes(r.id)
                                      ? prev.filter((id) => id !== r.id)
                                      : [...prev, r.id]
                                  )
                                }
                                className="accent-[#1d4ed8]"
                              />
                              <span className="px-1 py-0.5 rounded bg-slate-100 text-[9.5px] font-mono shrink-0">
                                {r.direction}
                              </span>
                              <span className="truncate">
                                {r.routeNumber ? `রুট #${toBengaliDigits(r.routeNumber)} · ` : ''}
                                {r.name}
                              </span>
                            </label>
                          );
                        })}
                    </div>
                  </div>
                )}

                {/* Google Maps Counter GPS Picker */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800">
                      গুগোল ম্যাপস অবস্থান ও রুট ETA (ঐচ্ছিক)
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowMapPicker((v) => !v)}
                      className="px-2.5 py-1 rounded-lg bg-[#eff6ff] hover:bg-[#dbeafe] text-[#1d4ed8] border border-[#bfdbfe] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Navigation className="w-3 h-3" />
                      <span>{showMapPicker ? 'ম্যাপ লুকান' : 'ম্যাপে অবস্থান পিন করুন'}</span>
                    </button>
                  </div>
                  {showMapPicker && (
                    <CounterCoordinatePicker
                      latStr={latStr}
                      lngStr={lngStr}
                      counterName={name}
                      onChangeCoords={(nextLat, nextLng) => {
                        setLatStr(nextLat);
                        setLngStr(nextLng);
                      }}
                      onClearCoords={() => {
                        setLatStr('');
                        setLngStr('');
                      }}
                    />
                  )}
                </div>

                {editingCounter && (
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">স্ট্যাটাস</label>
                    <select
                      value={status ?? 'active'}
                      disabled={Boolean(editingCounter?.isSystemFixed)}
                      onChange={(e) => setStatus(e.target.value as any)}
                      className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 disabled:opacity-65 disabled:cursor-not-allowed"
                    >
                      <option value="active">সক্রিয় (Active)</option>
                      <option value="inactive">নিষ্ক্রিয় (Inactive)</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="shrink-0 px-4 py-3 bg-[#eff6ff] border-t border-[#bfdbfe] flex items-center justify-end gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2.5 min-h-[44px] bg-white hover:bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-800 font-bold cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 min-h-[44px] vms-seatplan-btn rounded-xl text-xs font-bold cursor-pointer"
                >
                  সংরক্ষণ করুন
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* In-App Delete Confirmation Modal */}
      {confirmDeleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl shadow-2xl border border-[#b6c5d8] flex flex-col overflow-hidden">
            <div className="shrink-0 px-4 py-3 vms-seatplan-route-header flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-[#dc2626]" />
                <h3 className="font-bold text-sm text-slate-900">কাউন্টার মুছে ফেলার নিশ্চিতকরণ</h3>
              </div>
              <button
                type="button"
                disabled={deletingCounter}
                onClick={() => setConfirmDeleteTarget(null)}
                className="p-1 text-slate-600 hover:bg-black/5 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 text-xs text-slate-800 leading-relaxed">
              আপনি কি নিশ্চিত যে <strong>"{confirmDeleteTarget.name}"</strong> ({confirmDeleteTarget.code}) কাউন্টারটি স্থায়ীভাবে মুছে ফেলতে চান?
            </div>
            <div className="px-4 py-3 bg-[#f8fafc] border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deletingCounter}
                onClick={() => setConfirmDeleteTarget(null)}
                className="px-4 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={deletingCounter}
                onClick={confirmDeleteCounterAction}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deletingCounter ? 'মুছে ফেলা হচ্ছে...' : 'মুছে ফেলুন'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
