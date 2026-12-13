import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
import { api } from '../services/api.ts';
import type { Vehicle, SeatCapacity, Schedule, Driver, RouteItem } from '../types/index.ts';
import { toBengaliDigits, formatTaka, getTodayDhakaDate, formatBengaliDate, formatBengaliDateTime } from '../utils/formatters.ts';
import {
  buildWhatsAppUrl,
  normalizeWhatsAppPhone,
  buildOwnerWhatsAppMessage,
} from '../utils/whatsapp.ts';
import { countTransportTrips } from '../utils/routeSort.ts';
import { sortVehiclesAscending } from '../utils/sortUtils.ts';
import { SeatMap } from '../components/SeatMap.tsx';
import { DateInput } from '../components/DateInput.tsx';
import {
  VALID_SEAT_CAPACITIES,
  supportsEngineCover,
  getEffectiveSeatCapacity,
  getSeatPlanDescription,
} from '../utils/seatPlan.ts';
import {
  Bus,
  Plus,
  Edit,
  Eye,
  AlertTriangle,
  CheckCircle,
  RefreshCw,
  X,
  User,
  Phone,
  FileSpreadsheet,
  Printer,
  Layers,
  Trash2,
  MessageCircle,
  Truck,
  ChevronDown,
  Search,
  Check,
} from 'lucide-react';

export type VehiclesSubTab = 'fleet' | 'owners';

export const VehiclesPage: React.FC<{
  subTab?: VehiclesSubTab;
  onSubTabChange?: (tab: VehiclesSubTab) => void;
}> = ({ subTab, onSubTabChange }) => {
  const { canManageVehicles, activeCompanyId, user } = useAuth();
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [routes, setRoutes] = useState<RouteItem[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  // View Mode: 'fleet' (Vehicle list) or 'owners' (Owner fleet & trip report)
  const [viewTab, setViewTabState] = useState<VehiclesSubTab>(subTab || 'fleet');

  useEffect(() => {
    if (subTab && subTab !== viewTab) {
      setViewTabState(subTab);
    }
  }, [subTab]);

  const setViewTab = (tab: VehiclesSubTab) => {
    setViewTabState(tab);
    onSubTabChange?.(tab);
  };

  const [fleetLayout, setFleetLayout] = useState<'table' | 'grid'>('table');
  const [reportDate, setReportDate] = useState<string>(getTodayDhakaDate());
  const [reportMonth, setReportMonth] = useState<string>(getTodayDhakaDate().substring(0, 7)); // YYYY-MM

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingVehicle, setEditingVehicle] = useState<Vehicle | null>(null);
  const [regNo, setRegNo] = useState<string>('');
  const [seatCapacity, setSeatCapacity] = useState<SeatCapacity>(42);
  const [hasEngineCoverSeats, setHasEngineCoverSeats] = useState<boolean>(false);
  const [ownerName, setOwnerName] = useState<string>('');
  const [ownerPhone, setOwnerPhone] = useState<string>('');
  const [driverName, setDriverName] = useState<string>('');
  const [isDriverPopupOpen, setIsDriverPopupOpen] = useState<boolean>(false);
  const [driverSearch, setDriverSearch] = useState<string>('');
  const [status, setStatus] = useState<'active' | 'maintenance' | 'inactive'>('active');
  const [notes, setNotes] = useState<string>('');

  // Seat Layout Preview Modal & Inline Delete Modal
  const [previewVehicle, setPreviewVehicle] = useState<Vehicle | null>(null);
  const [confirmDeleteVehicle, setConfirmDeleteVehicle] = useState<Vehicle | null>(null);
  const [deletingVehicle, setDeletingVehicle] = useState<boolean>(false);

  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');

  const fetchVehiclesAndSchedules = async () => {
    setLoading(true);
    try {
      const [vRes, sRes, dRes, rRes] = await Promise.all([
        api.getVehicles(),
        api.getSchedules(), // fetch all recent schedules to calculate shareholder trip counts
        api.getDrivers().catch(() => ({ drivers: [] as Driver[] })),
        api.getRoutes().catch(() => ({ routes: [] as RouteItem[] })),
      ]);
      setVehicles(sortVehiclesAscending(vRes.vehicles || []));
      setSchedules(sRes.schedules);
      setDrivers(dRes.drivers || []);
      setRoutes(rRes.routes || []);
    } catch (err) {
      console.error('Failed to load vehicles:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchVehiclesAndSchedules();
  }, []);

  const refreshDriversList = async () => {
    try {
      const dRes = await api.getDrivers();
      setDrivers(dRes.drivers || []);
    } catch {}
  };

  const filteredPopupDrivers = useMemo(() => {
    const q = driverSearch.trim().toLowerCase();
    if (!q) return drivers;
    return drivers.filter((d) => d.name.toLowerCase().includes(q));
  }, [drivers, driverSearch]);

  const openAddModal = () => {
    setEditingVehicle(null);
    setRegNo('');
    setSeatCapacity(42);
    setHasEngineCoverSeats(false);
    setOwnerName('');
    setOwnerPhone('');
    setDriverName('');
    setDriverSearch('');
    setIsDriverPopupOpen(false);
    setStatus('active');
    setNotes('');
    setErrorMsg('');
    setIsModalOpen(true);
    refreshDriversList();
  };

  const openEditModal = (v: Vehicle) => {
    setEditingVehicle(v);
    setRegNo(v.regNo || '');
    setSeatCapacity(v.seatCapacity || 42);
    setHasEngineCoverSeats(Boolean(v.hasEngineCoverSeats && supportsEngineCover(v.seatCapacity || 42)));
    setOwnerName(v.ownerName || '');
    setOwnerPhone(v.ownerPhone || '');
    setDriverName(v.driverName || '');
    setDriverSearch('');
    setIsDriverPopupOpen(false);
    setStatus(v.status || 'active');
    setNotes(v.notes || '');
    setErrorMsg('');
    setIsModalOpen(true);
    refreshDriversList();
  };

  const parsedRegTokens = useMemo(() => {
    return Array.from(
      new Set(
        regNo
          .split(/[,،\n]+/)
          .map((r) => r.trim())
          .filter(Boolean)
      )
    );
  }, [regNo]);

  const routeRentMap = useMemo(() => {
    return new Map<string, number>(routes.map((r) => [r.id, Number(r.baseFare || 0)]));
  }, [routes]);

  const getScheduleVehicleRent = (s: Schedule): number => {
    return Number(s.vehicleRent ?? routeRentMap.get(s.routeId) ?? 0);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!regNo.trim()) {
      setErrorMsg('গাড়ির নম্বর আবশ্যক!');
      return;
    }
    if (!ownerName.trim()) {
      setErrorMsg('পরিচালকের নাম আবশ্যক!');
      return;
    }

    try {
      const effectiveEngineCover = supportsEngineCover(seatCapacity) ? hasEngineCoverSeats : false;
      if (editingVehicle) {
        await api.updateVehicle(editingVehicle.id, {
          regNo: regNo.trim(),
          seatCapacity,
          hasEngineCoverSeats: effectiveEngineCover,
          ownerName: ownerName.trim(),
          ownerPhone: ownerPhone.trim(),
          driverName: driverName.trim(),
        });
        setSuccessMsg(`গাড়ি "${regNo}" এর তথ্য সফলভাবে আপডেট হয়েছে!`);
      } else {
        const res = await api.createVehicle({
          regNo: regNo.trim(),
          seatCapacity,
          hasEngineCoverSeats: effectiveEngineCover,
          ownerName: ownerName.trim(),
          ownerPhone: ownerPhone.trim(),
          driverName: driverName.trim(),
          companyId: activeCompanyId || user?.companyId,
        });
        const createdCount = res.createdCount || res.vehicles?.length || 1;
        const skippedNote =
          res.skippedRegs && res.skippedRegs.length > 0
            ? ` (আগে থেকেই থাকায় বাদ: ${res.skippedRegs.join(', ')})`
            : '';
        setSuccessMsg(
          createdCount > 1
            ? `পরিচালক "${ownerName.trim()}" এর নামে একসাথে ${toBengaliDigits(createdCount)}টি গাড়ি যুক্ত হয়েছে!${skippedNote}`
            : `নতুন গাড়ি "${res.vehicle?.regNo || regNo.trim()}" (পরিচালক: ${ownerName.trim()}) সফলভাবে যুক্ত হয়েছে!${skippedNote}`
        );
      }
      setIsModalOpen(false);
      setIsDriverPopupOpen(false);
      await fetchVehiclesAndSchedules();
    } catch (err: any) {
      setErrorMsg(err.message || 'গাড়ি সংরক্ষণ ব্যর্থ হয়েছে।');
    }
  };

  const handleDeleteVehicle = (v: Vehicle) => {
    setErrorMsg('');
    setSuccessMsg('');
    setConfirmDeleteVehicle(v);
  };

  const executeDeleteVehicle = async () => {
    if (!confirmDeleteVehicle || deletingVehicle) return;
    setDeletingVehicle(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await api.deleteVehicle(confirmDeleteVehicle.id);
      setSuccessMsg(`গাড়ি "${confirmDeleteVehicle.regNo}" সফলভাবে মুছে ফেলা হয়েছে!`);
      setConfirmDeleteVehicle(null);
      await fetchVehiclesAndSchedules();
    } catch (err: any) {
      setErrorMsg(err.message || 'গাড়ি ডিলিট ব্যর্থ হয়েছে।');
    } finally {
      setDeletingVehicle(false);
    }
  };

  // Owner-wise Analytics Calculation
  const ownerStats = useMemo(() => {
    const map = new Map<
      string,
      {
        ownerName: string;
        ownerPhone: string;
        vehicles: Vehicle[];
        dailyTrips: Schedule[];
        monthlyTrips: Schedule[];
        allTrips: Schedule[];
      }
    >();

  // Index vehicles by shareholder
    for (const v of vehicles) {
      const oName = v.ownerName?.trim() || 'অনির্দিষ্ট পরিচালক';
      if (!map.has(oName)) {
        map.set(oName, {
          ownerName: oName,
          ownerPhone: v.ownerPhone || '',
          vehicles: [],
          dailyTrips: [],
          monthlyTrips: [],
          allTrips: [],
        });
      }
      const entry = map.get(oName)!;
      entry.vehicles.push(v);
      if (!entry.ownerPhone && v.ownerPhone) {
        entry.ownerPhone = v.ownerPhone;
      }
    }

    // Index schedules to director's vehicles
    const vehicleToOwner = new Map<string, string>();
    for (const v of vehicles) {
      vehicleToOwner.set(v.id, v.ownerName?.trim() || 'অনির্দিষ্ট পরিচালক');
      vehicleToOwner.set(v.regNo, v.ownerName?.trim() || 'অনির্দিষ্ট পরিচালক');
    }

    for (const s of schedules) {
      if (s.status === 'cancelled') continue;
      const oName =
        s.vehicleOwnerName?.trim() ||
        vehicleToOwner.get(s.vehicleId) ||
        vehicleToOwner.get(s.vehicleRegNo);
      if (oName && map.has(oName)) {
        const entry = map.get(oName)!;
        entry.allTrips.push(s);
        if (s.date === reportDate) {
          entry.dailyTrips.push(s);
        }
        if (s.date && s.date.startsWith(reportMonth)) {
          entry.monthlyTrips.push(s);
        }
      }
    }

    return Array.from(map.values()).sort((a, b) => b.vehicles.length - a.vehicles.length);
  }, [vehicles, schedules, reportDate, reportMonth]);

  // Export Shareholder Trip Report to Excel/CSV
  const exportOwnerReportToExcel = () => {
    if (ownerStats.length === 0) {
      setErrorMsg('এক্সপোর্ট করার মতো পরিচালকের তথ্য নেই!');
      return;
    }

    const headers = [
      'ক্রমিক',
      'পরিচালকের নাম',
      'মোবাইল',
      'মোট গাড়ি',
      'গাড়ির নম্বরসমূহ',
      `নির্বাচিত দিনে ট্রিপ (${reportDate})`,
      `দিনে মোট আয় (৳)`,
      `দিনে গাড়ি ভাড়া আপ+ডাউন (৳)`,
      `চলতি মাসে ট্রিপ (${reportMonth})`,
      'মাসে বিক্রিত আসন',
      'মাসে সিট ভাড়া আয় (৳)',
      'মাসে মালের ভাড়া (৳)',
      'মাসে মোট আয় (সিট+মাল) (৳)',
      'মাসে গাড়ি ভাড়া আপ+ডাউন (৳)',
    ];

    const rows = ownerStats.map((o, idx) => {
      const dailyAmount = o.dailyTrips.reduce((acc, t) => acc + (t.totalCollection || 0), 0);
      const dailyRent = o.dailyTrips.reduce((acc, t) => acc + getScheduleVehicleRent(t), 0);
      const monthlySeats = o.monthlyTrips.reduce((acc, t) => acc + (t.totalBookedSeats || 0), 0);
      const monthlyCargo = o.monthlyTrips.reduce((acc, t) => acc + (Number(t.totalCargoCollection) || 0), 0);
      const monthlyAmount = o.monthlyTrips.reduce((acc, t) => acc + (t.totalCollection || 0), 0);
      const monthlyRent = o.monthlyTrips.reduce((acc, t) => acc + getScheduleVehicleRent(t), 0);
      const monthlySeatFare = o.monthlyTrips.reduce((acc, t) => {
        const cargo = Math.max(0, Number(t.totalCargoCollection) || 0);
        const total = Math.max(0, Number(t.totalCollection) || 0);
        return acc + (t.totalSeatCollection !== undefined ? Number(t.totalSeatCollection) : Math.max(0, total - cargo));
      }, 0);
      const dailyTripUnits = countTransportTrips(o.dailyTrips).trips;
      const monthlyTripUnits = countTransportTrips(o.monthlyTrips).trips;
      return [
        idx + 1,
        `"${o.ownerName}"`,
        `"${o.ownerPhone || '-'}"`,
        o.vehicles.length,
        `"${o.vehicles.map((v) => v.regNo).join(', ')}"`,
        dailyTripUnits,
        dailyAmount,
        dailyRent,
        monthlyTripUnits,
        monthlySeats,
        monthlySeatFare,
        monthlyCargo,
        monthlyAmount,
        monthlyRent,
      ].join(',');
    });

    const csvContent =
      '\uFEFF' +
      [
        `"Transport Organization Management System — পরিচালকভিত্তিক গাড়ির বহর, আয় ও গাড়ি ভাড়া রিপোর্ট"`,
        `"তারিখ: ${formatBengaliDate(reportDate)} | মাস: ${reportMonth} | প্রিন্ট সময়: ${formatBengaliDateTime(new Date().toISOString())}"`,
        headers.join(','),
        ...rows,
      ].join('\r\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Director-Report-${reportMonth}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-3">
      {/* Compact Header */}
      <div className="vms-seatplan-route-card rounded-xl overflow-hidden">
        <div className="vms-seatplan-route-header flex-wrap sm:flex-nowrap gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Bus className="w-4 h-4 shrink-0 text-[#0284c7] dark:text-[#5ceeff]" />
            <div className="min-w-0">
              <h2 className="text-xs sm:text-sm font-bold leading-tight truncate text-slate-900 dark:text-white">
                গাড়ি ও পরিচালক ব্যবস্থাপনা (Fleet &amp; Directors)
              </h2>
              <p className="hidden sm:block text-[10px] text-slate-600 dark:text-slate-300 leading-tight truncate">
                পরিচালক গ্রুপ, গাড়ির বহর, ট্রিপ আয় ও আপ-ডাউন গাড়ি ভাড়া হিসাব
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {/* View Tab Toggle */}
            <div className="flex vms-tab-group p-0.5 rounded-lg text-[11px] font-bold gap-0.5">
              <button
                type="button"
                onClick={() => setViewTab('fleet')}
                className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                  viewTab === 'fleet' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                গাড়ির বহর ({toBengaliDigits(vehicles.length)})
              </button>
              <button
                type="button"
                onClick={() => setViewTab('owners')}
                className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                  viewTab === 'owners' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                পরিচালকভিত্তিক ({toBengaliDigits(ownerStats.length)})
              </button>
            </div>

            <button
              type="button"
              onClick={fetchVehiclesAndSchedules}
              className="p-1.5 vms-seatplan-btn rounded-lg transition-colors cursor-pointer"
              title="রিফ্রেশ"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>

            {canManageVehicles && (
              <button
                type="button"
                onClick={openAddModal}
                className="px-2.5 py-1 vms-seatplan-btn text-[11px] font-extrabold rounded-lg transition-all flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-emerald-700 dark:text-[#22ff66]" />
                <span>নতুন গাড়ি যুক্ত</span>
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

      {errorMsg && (
        <div className="p-2.5 bg-red-50 text-red-700 rounded-xl text-xs font-semibold border border-red-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Tab 1: Standard Vehicles List View with Owner Names */}
      {viewTab === 'fleet' && (
        <div className="space-y-2">
          <div className="bg-white px-2.5 py-1.5 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-800">
              মোট নিবন্ধিত গাড়ি: <strong className="text-[#1d4ed8]">{toBengaliDigits(vehicles.length)}</strong> টি
            </span>
            <div className="flex items-center gap-1 vms-tab-group p-0.5 rounded-lg text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setFleetLayout('table')}
                className={`px-2.5 py-1 rounded-md flex items-center gap-1 transition-all cursor-pointer ${
                  fleetLayout === 'table' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                <FileSpreadsheet className="w-3 h-3" />
                <span>এক্সেল শীট</span>
              </button>
              <button
                type="button"
                onClick={() => setFleetLayout('grid')}
                className={`px-2.5 py-1 rounded-md flex items-center gap-1 transition-all cursor-pointer ${
                  fleetLayout === 'grid' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                <Layers className="w-3 h-3" />
                <span>কার্ড ভিউ</span>
              </button>
            </div>
          </div>

          {fleetLayout === 'table' ? (
            <div className="vms-seatplan-route-card rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr>
                      <th className="py-1.5 px-2 text-center w-10">নং</th>
                      <th className="py-1.5 px-2">গাড়ির নম্বর (Reg No)</th>
                      <th className="py-1.5 px-2">পরিচালক</th>
                      <th className="py-1.5 px-2">ড্রাইভারের নাম</th>
                      <th className="py-1.5 px-2">মোবাইল</th>
                      <th className="py-1.5 px-2 text-center">আসন সংখ্যা</th>
                      <th className="py-1.5 px-2 text-center">আজকের ট্রিপ</th>
                      <th className="py-1.5 px-2 text-center">চলতি মাসের ট্রিপ</th>
                      <th className="py-1.5 px-2 text-center w-20">স্ট্যাটাস</th>
                      <th className="py-1.5 px-2 text-center w-[86px]">একশন</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#b6c5d8] dark:divide-[#4163a1] font-medium">
                    {vehicles.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="py-12 text-center text-slate-400 border border-slate-200">
                          কোনো গাড়ি নিবন্ধিত নেই। "+ নতুন গাড়ি যুক্ত" বাটনে ক্লিক করে একসাথে গাড়ি ও পরিচালক যুক্ত করুন।
                        </td>
                      </tr>
                    ) : (
                      vehicles.map((v, idx) => {
                        const todayCount = countTransportTrips(
                          schedules.filter(
                            (s) => s.vehicleId === v.id && s.date === reportDate && s.status !== 'cancelled'
                          )
                        ).trips;
                        const monthCount = countTransportTrips(
                          schedules.filter(
                            (s) => s.vehicleId === v.id && s.date && s.date.startsWith(reportMonth) && s.status !== 'cancelled'
                          )
                        ).trips;

                        return (
                          <tr key={v.id} className="odd:bg-white even:bg-[#f1f5f9] hover:bg-[#eff6ff] transition-colors">
                            <td className="py-1.5 px-2 border-r border-slate-200 text-center font-mono font-bold text-slate-500">
                              {toBengaliDigits(idx + 1)}
                            </td>
                            <td className="py-1.5 px-2 border-r border-slate-200 font-bold text-slate-900 font-mono whitespace-nowrap">
                              <div className="flex items-center gap-1">
                                <Bus className="w-3.5 h-3.5 text-[#1d4ed8] shrink-0" />
                                <span>{v.regNo}</span>
                              </div>
                            </td>
                            <td className="py-1.5 px-2 border-r border-slate-200 font-bold text-slate-800">
                              {v.ownerName || 'সাধারণ'}
                            </td>
                            <td className="py-1.5 px-2 border-r border-slate-200 font-bold text-[#1e3a8a]">
                              {v.driverName ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#eff6ff] border border-[#bfdbfe] text-[11px] whitespace-nowrap">
                                  <Truck className="w-3 h-3 text-[#1d4ed8] shrink-0" />
                                  <span>{v.driverName}</span>
                                </span>
                              ) : (
                                <span className="text-slate-400 font-normal italic">নির্ধারিত নয়</span>
                              )}
                            </td>
                            <td className="py-1.5 px-2 border-r border-slate-200 font-mono text-slate-700">
                              {v.ownerPhone ? (
                                <div className="flex flex-col items-start gap-0.5">
                                  <a href={`tel:${v.ownerPhone}`} className="hover:text-[#1d4ed8] flex items-center gap-1 whitespace-nowrap">
                                    <Phone className="w-3 h-3 text-slate-400" />
                                    <span>{v.ownerPhone}</span>
                                  </a>
                                  {normalizeWhatsAppPhone(v.ownerPhone) && (
                                    <a
                                      href={buildWhatsAppUrl(
                                        v.ownerPhone,
                                        `*${user?.company?.name || 'কাউন্টার টিকেটিং'}*\nপরিচালক: ${v.ownerName || 'সাধারণ'}\nগাড়ি: ${v.regNo}\nআজ (${reportDate}) ট্রিপ: ${toBengaliDigits(todayCount)} টি\nচলতি মাস (${reportMonth}) ট্রিপ: ${toBengaliDigits(monthCount)} টি`
                                      )}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-[#eff6ff] hover:bg-[#dbeafe] text-[#1d4ed8] border border-[#bfdbfe] rounded text-[10px] font-sans font-bold"
                                      title="হোয়াটসঅ্যাপে বার্তা পাঠান"
                                    >
                                      <MessageCircle className="w-2.5 h-2.5" />
                                      <span>WA</span>
                                    </a>
                                  )}
                                </div>
                              ) : (
                                <span className="text-slate-400 italic">প্রযোজ্য নয়</span>
                              )}
                            </td>
                            <td className="py-1.5 px-2 border-r border-slate-200 text-center">
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#f8fafc] text-[#1e3a8a] border border-slate-200 tabular-nums whitespace-nowrap">
                                {toBengaliDigits(v.seatCapacity)} সিট
                                {v.hasEngineCoverSeats && supportsEngineCover(v.seatCapacity)
                                  ? ` + ৬ ইঞ্জিন (${toBengaliDigits(getEffectiveSeatCapacity(v.seatCapacity, true))})`
                                  : ''}
                              </span>
                            </td>
                            <td className="py-1.5 px-2 text-center font-bold text-[#1e3a8a] dark:text-[#5ceeff] tabular-nums whitespace-nowrap">
                              {toBengaliDigits(todayCount)} টি
                            </td>
                            <td className="py-1.5 px-2 text-center tabular-nums whitespace-nowrap">
                              <span className="inline-block px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-900 border border-emerald-300 dark:bg-emerald-950/60 dark:text-[#22ff66] dark:border-emerald-700 font-extrabold">
                                {toBengaliDigits(monthCount)} টি
                              </span>
                            </td>
                            <td className="py-1.5 px-2 text-center">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold whitespace-nowrap ${
                                  v.status === 'active'
                                    ? 'bg-[#eff6ff] text-[#1d4ed8] border border-[#bfdbfe]'
                                    : v.status === 'maintenance'
                                    ? 'bg-amber-50 text-amber-900 border border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700'
                                    : 'bg-[#f8fafc] text-slate-600 border border-slate-200'
                                }`}
                              >
                                {v.status === 'active' ? 'সক্রিয়' : v.status === 'maintenance' ? 'সার্ভিসিং' : 'নিষ্ক্রিয়'}
                              </span>
                            </td>
                            <td className="py-1.5 px-1.5 text-center w-[86px]">
                              <div className="flex flex-col gap-1 items-stretch">
                                <button
                                  type="button"
                                  onClick={() => setPreviewVehicle(v)}
                                  className="w-full px-1.5 py-0.5 bg-[#f8fafc] hover:bg-[#eff6ff] text-[#1e3a8a] border border-slate-200 rounded text-[10px] font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                                  title="সিট ম্যাপ"
                                >
                                  <Eye className="w-2.5 h-2.5" />
                                  <span>সিট ম্যাপ</span>
                                </button>
                                {canManageVehicles && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => openEditModal(v)}
                                      className="w-full px-1.5 py-0.5 text-[#1d4ed8] bg-[#eff6ff] hover:bg-[#dbeafe] border border-[#bfdbfe] rounded text-[10px] font-bold transition-colors cursor-pointer inline-flex items-center justify-center gap-1"
                                      title="সম্পাদনা"
                                    >
                                      <Edit className="w-2.5 h-2.5" />
                                      <span>এডিট</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteVehicle(v)}
                                      className="w-full px-1.5 py-0.5 text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded text-[10px] font-bold transition-colors cursor-pointer inline-flex items-center justify-center gap-1"
                                      title="মুছে ফেলুন"
                                    >
                                      <Trash2 className="w-2.5 h-2.5" />
                                      <span>ডিলিট</span>
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {vehicles.map((v) => {
                const todayCount = countTransportTrips(
                  schedules.filter(
                    (s) => s.vehicleId === v.id && s.date === reportDate && s.status !== 'cancelled'
                  )
                ).trips;
                const monthCount = countTransportTrips(
                  schedules.filter(
                    (s) => s.vehicleId === v.id && s.date && s.date.startsWith(reportMonth) && s.status !== 'cancelled'
                  )
                ).trips;

                return (
                  <div
                    key={v.id}
                    className="vms-seatplan-route-card rounded-xl overflow-hidden flex flex-col justify-between"
                  >
                    <div className="vms-seatplan-route-header">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Bus className="w-3.5 h-3.5 shrink-0 text-[#0284c7] dark:text-[#5ceeff]" />
                        <h3 className="font-bold text-xs truncate font-mono text-slate-900 dark:text-white">{v.regNo}</h3>
                      </div>
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 border ${
                        v.status === 'active'
                          ? 'bg-emerald-50 text-emerald-900 border-emerald-300 dark:bg-emerald-950/60 dark:text-[#22ff66] dark:border-emerald-700'
                          : v.status === 'maintenance'
                          ? 'bg-amber-50 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700'
                          : 'vms-seatplan-block text-slate-800 dark:text-slate-300'
                      }`}>
                        {v.status === 'active' ? 'সক্রিয়' : v.status === 'maintenance' ? 'সার্ভিসিং' : 'নিষ্ক্রিয়'}
                      </span>
                    </div>

                    <div className="p-3 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] pb-1.5 border-b border-slate-200">
                        <span className="font-bold text-[#1e3a8a] flex items-center gap-1">
                          <User className="w-3 h-3 text-[#1d4ed8]" />
                          <span>পরিচালক: {v.ownerName || 'সাধারণ'}</span>
                        </span>
                        {v.driverName && (
                          <span className="font-bold text-[#1d4ed8] flex items-center gap-1">
                            <Truck className="w-3 h-3" />
                            <span>{v.driverName}</span>
                          </span>
                        )}
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 font-medium">আসন সংখ্যা:</span>
                        <span className="font-bold text-[#1e3a8a] bg-[#eff6ff] px-2.5 py-0.5 rounded-lg border border-[#bfdbfe] tabular-nums">
                          {toBengaliDigits(v.seatCapacity)} সিট
                          {v.hasEngineCoverSeats && supportsEngineCover(v.seatCapacity)
                            ? ` + ৬ ইঞ্জিন (${toBengaliDigits(getEffectiveSeatCapacity(v.seatCapacity, true))})`
                            : ''}
                        </span>
                      </div>

                      {v.ownerPhone && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-600 font-medium">মোবাইল:</span>
                          <div className="flex items-center gap-2">
                            <a
                              href={`tel:${v.ownerPhone}`}
                              className="font-mono text-[#1d4ed8] font-semibold hover:underline flex items-center gap-1"
                            >
                              <Phone className="w-3 h-3" />
                              <span>{v.ownerPhone}</span>
                            </a>
                            {normalizeWhatsAppPhone(v.ownerPhone) && (
                              <a
                                href={buildWhatsAppUrl(
                                  v.ownerPhone,
                                  `*${user?.company?.name || 'কাউন্টার টিকেটিং'}*\nপরিচালক: ${v.ownerName || 'সাধারণ'}\nগাড়ি: ${v.regNo}\nআজ (${reportDate}) ট্রিপ: ${toBengaliDigits(todayCount)} টি\nচলতি মাস (${reportMonth}) ট্রিপ: ${toBengaliDigits(monthCount)} টি`
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2 py-0.5 vms-seatplan-btn rounded-md text-[10px] font-bold"
                                title="হোয়াটসঅ্যাপে বার্তা পাঠান"
                              >
                                <MessageCircle className="w-3 h-3 text-emerald-700 dark:text-[#22ff66]" />
                                <span>হোয়াটসঅ্যাপ</span>
                              </a>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Trip Counts Today & Monthly */}
                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-[#254173]">
                        <div className="p-2 bg-[#f8fafc] dark:bg-[#0f1d36] rounded-xl border border-slate-200 dark:border-[#2b4a82] text-center">
                          <div className="text-[10px] text-slate-600 dark:text-slate-300">আজকের ট্রিপ</div>
                          <div className="text-sm font-black text-slate-900 dark:text-[#5ceeff] mt-0.5">
                            {toBengaliDigits(todayCount)} টি
                          </div>
                        </div>

                        <div className="p-2 bg-emerald-50/75 dark:bg-[#152647] rounded-xl border border-emerald-300 dark:border-emerald-600/60 text-center">
                          <div className="text-[10px] font-bold text-slate-700 dark:text-slate-200">চলতি মাসে ট্রিপ</div>
                          <div className="text-sm font-black text-emerald-800 dark:text-[#22ff66] mt-0.5">
                            {toBengaliDigits(monthCount)} টি
                          </div>
                        </div>
                      </div>

                      <div className="pt-1 text-slate-500 text-[11px] truncate">
                        {v.notes ? `নোট: ${v.notes}` : 'কোনো অতিরিক্ত নোট নেই'}
                      </div>
                    </div>

                    <div className="px-3 py-2 bg-[#f8fafc] border-t border-slate-200 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setPreviewVehicle(v)}
                        className="px-3 py-1.5 bg-white hover:bg-[#eff6ff] text-[#1e3a8a] border border-slate-200 rounded-xl text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>সিট ম্যাপ</span>
                      </button>

                      {canManageVehicles && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(v)}
                            className="px-2.5 py-1.5 bg-[#eff6ff] hover:bg-[#dbeafe] text-[#1d4ed8] border border-[#bfdbfe] rounded-xl text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                            title="সম্পাদনা"
                          >
                            <Edit className="w-3.5 h-3.5" />
                            <span>এডিট</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteVehicle(v)}
                            className="px-2.5 py-1.5 bg-white hover:bg-red-50 text-red-600 border border-slate-200 rounded-xl text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                            title="মুছে ফেলুন"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>ডিলিট</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Owner-wise Fleet & Trip Audit View */}
      {viewTab === 'owners' && (
        <div className="space-y-3">
          {/* Filter Bar for Owner Report */}
          <div className="bg-white p-2.5 rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {/* Daily Filter */}
              <div className="flex items-center gap-1.5 bg-[#f8fafc] px-2.5 py-1 rounded-lg border border-slate-200 text-[11px] font-semibold">
                <span className="text-slate-600">দিন:</span>
                <DateInput
                  value={reportDate ?? ''}
                  onChange={(e) => setReportDate(e.target.value)}
                  className="bg-transparent outline-none cursor-pointer font-bold text-[#1e3a8a]"
                />
              </div>

              {/* Month Filter */}
              <div className="flex items-center gap-1.5 bg-[#f8fafc] px-2.5 py-1 rounded-lg border border-slate-200 text-[11px] font-semibold">
                <span className="text-slate-600">মাস:</span>
                <input
                  type="month"
                  value={reportMonth ?? ''}
                  onChange={(e) => setReportMonth(e.target.value)}
                  className="bg-transparent outline-none cursor-pointer font-bold text-[#1e3a8a]"
                />
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={exportOwnerReportToExcel}
                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white border border-emerald-500 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer shadow-2xs"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>এক্সেল (.CSV)</span>
              </button>

              <button
                type="button"
                onClick={() => window.print()}
                className="px-2.5 py-1 vms-seatplan-btn rounded-lg text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-[#0284c7] dark:text-[#5ceeff]" />
                <span>প্রিন্ট</span>
              </button>
            </div>
          </div>

          {/* Shareholder Group Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {ownerStats.map((o, ownerIdx) => {
              const monthlySeats = o.monthlyTrips.reduce((acc, t) => acc + (t.totalBookedSeats || 0), 0);
              const monthlyCargo = o.monthlyTrips.reduce((acc, t) => acc + (Number(t.totalCargoCollection) || 0), 0);
              const monthlySeatFare = o.monthlyTrips.reduce((acc, t) => {
                const cargo = Math.max(0, Number(t.totalCargoCollection) || 0);
                const total = Math.max(0, Number(t.totalCollection) || 0);
                return acc + (t.totalSeatCollection !== undefined ? Number(t.totalSeatCollection) : Math.max(0, total - cargo));
              }, 0);
              const monthlyAmount = monthlySeatFare + monthlyCargo;
              const monthlyVehicleRent = o.monthlyTrips.reduce((acc, t) => acc + getScheduleVehicleRent(t), 0);

              const dailySeats = o.dailyTrips.reduce((acc, t) => acc + (t.totalBookedSeats || 0), 0);
              const dailyCargo = o.dailyTrips.reduce((acc, t) => acc + (Number(t.totalCargoCollection) || 0), 0);
              const dailySeatFare = o.dailyTrips.reduce((acc, t) => {
                const cargo = Math.max(0, Number(t.totalCargoCollection) || 0);
                const total = Math.max(0, Number(t.totalCollection) || 0);
                return acc + (t.totalSeatCollection !== undefined ? Number(t.totalSeatCollection) : Math.max(0, total - cargo));
              }, 0);
              const dailyAmount = dailySeatFare + dailyCargo;
              const dailyVehicleRent = o.dailyTrips.reduce((acc, t) => acc + getScheduleVehicleRent(t), 0);

              // Per-vehicle breakdown inside this shareholder group (0.5 per UP/DOWN single)
              const groupDailyTripCount = countTransportTrips(o.dailyTrips).trips;
              const groupMonthlyTripCount = countTransportTrips(o.monthlyTrips).trips;
              const perVehicleRows = o.vehicles.map((v) => {
                const vDaily = o.dailyTrips.filter((t) => t.vehicleId === v.id || t.vehicleRegNo === v.regNo);
                const vMonthly = o.monthlyTrips.filter((t) => t.vehicleId === v.id || t.vehicleRegNo === v.regNo);
                return {
                  vehicle: v,
                  dailyTrips: countTransportTrips(vDaily).trips,
                  dailyIncome: vDaily.reduce((sum, t) => sum + (Number(t.totalCollection) || 0), 0),
                  dailyRent: vDaily.reduce((sum, t) => sum + getScheduleVehicleRent(t), 0),
                  monthlyTrips: countTransportTrips(vMonthly).trips,
                  monthlyIncome: vMonthly.reduce((sum, t) => sum + (Number(t.totalCollection) || 0), 0),
                  monthlyRent: vMonthly.reduce((sum, t) => sum + getScheduleVehicleRent(t), 0),
                };
              });

              return (
                <div
                  key={o.ownerName}
                  className="vms-seatplan-route-card rounded-xl overflow-hidden flex flex-col justify-between"
                >
                  {/* Shareholder Header */}
                  <div className="vms-seatplan-route-header">
                    <div className="flex items-center gap-2 min-w-0">
                      <User className="w-4 h-4 shrink-0 text-[#0284c7] dark:text-[#5ceeff]" />
                      <div className="min-w-0">
                        <h3 className="font-bold text-xs sm:text-sm truncate text-slate-900 dark:text-white">
                          {toBengaliDigits(ownerIdx + 1)}. {o.ownerName}
                        </h3>
                        {o.ownerPhone && (
                          <div className="text-[10px] text-slate-600 dark:text-slate-300 font-mono truncate">
                            {o.ownerPhone}
                          </div>
                        )}
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded vms-seatplan-block text-[10px] font-bold text-slate-900 dark:text-white shrink-0 whitespace-nowrap">
                      {toBengaliDigits(o.vehicles.length)} টি গাড়ি
                    </span>
                  </div>

                  <div className="p-3 space-y-2.5">
                    {/* Per-Vehicle Breakdown Table inside Shareholder Group */}
                    <div className="border border-[#b6c5d8] dark:border-[#4163a1] rounded-xl overflow-hidden">
                      <table className="w-full text-[11px] border-collapse">
                        <thead>
                          <tr>
                            <th className="py-1.5 px-2 text-left">গাড়ি নাম্বার</th>
                            <th className="py-1.5 px-2 text-center">ট্রিপ (দিন/মাস)</th>
                            <th className="py-1.5 px-2 text-right">আয় (দিন/মাস)</th>
                            <th className="py-1.5 px-2 text-right">গাড়ি ভাড়া (আপ+ডাউন)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {perVehicleRows.map((row) => (
                            <tr key={row.vehicle.id} className="odd:bg-white even:bg-[#f1f5f9]">
                              <td className="py-1.5 px-2 border-r border-slate-200 font-bold text-slate-900">
                                <div className="font-mono">{row.vehicle.regNo}</div>
                                <div className="text-[9.5px] text-slate-500 font-normal tabular-nums">
                                  {toBengaliDigits(getEffectiveSeatCapacity(row.vehicle.seatCapacity, row.vehicle.hasEngineCoverSeats))} আসন
                                </div>
                              </td>
                              <td className="py-1.5 px-2 border-r border-slate-200 text-center font-bold text-[#1e3a8a] tabular-nums">
                                {toBengaliDigits(row.dailyTrips)} / {toBengaliDigits(row.monthlyTrips)} টি
                              </td>
                              <td className="py-1.5 px-2 border-r border-slate-200 text-right font-bold tabular-nums">
                                <div className="text-[#16a34a]">{formatTaka(row.dailyIncome)}</div>
                                <div className="text-[9.5px] text-slate-500 font-semibold">মাস: {formatTaka(row.monthlyIncome)}</div>
                              </td>
                              <td className="py-1.5 px-2 text-right font-bold tabular-nums">
                                <div className="text-[#1d4ed8]">{formatTaka(row.dailyRent)}</div>
                                <div className="text-[9.5px] text-slate-500 font-semibold">মাস: {formatTaka(row.monthlyRent)}</div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="font-extrabold">
                            <td className="py-1.5 px-2">গ্রুপ মোট ({toBengaliDigits(o.vehicles.length)} গাড়ি)</td>
                            <td className="py-1.5 px-2 text-center tabular-nums">
                              {toBengaliDigits(groupDailyTripCount)} / {toBengaliDigits(groupMonthlyTripCount)} টি
                            </td>
                            <td className="py-1.5 px-2 text-right tabular-nums text-[#16a34a] dark:text-[#22ff66]">
                              {formatTaka(dailyAmount)} / {formatTaka(monthlyAmount)}
                            </td>
                            <td className="py-1.5 px-2 text-right tabular-nums text-[#1d4ed8] dark:text-[#5ceeff]">
                              {formatTaka(dailyVehicleRent)} / {formatTaka(monthlyVehicleRent)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>

                    {/* Trip Statistics: Daily vs Monthly */}
                    <div className="grid grid-cols-2 gap-2.5">
                      {/* Selected Day Stats */}
                      <div className="p-2.5 bg-[#f8fafc] dark:bg-[#0f1d36] rounded-xl border border-slate-200 dark:border-[#2b4a82]">
                        <div className="text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                          নির্বাচিত দিন ({formatBengaliDate(reportDate)})
                        </div>
                        <div className="text-base font-black text-slate-900 dark:text-[#5ceeff] tabular-nums">
                          {toBengaliDigits(groupDailyTripCount)} <span className="text-xs font-semibold">টি ট্রিপ</span>
                        </div>
                        <div className="text-[11px] text-slate-700 dark:text-slate-200 mt-0.5 tabular-nums">
                          যাত্রী: {toBengaliDigits(dailySeats)} | আয়: <strong className="text-[#16a34a] dark:text-[#22ff66]">{formatTaka(dailyAmount)}</strong>
                        </div>
                        <div className="text-[10.5px] text-[#1d4ed8] dark:text-[#5ceeff] font-bold mt-0.5 tabular-nums">
                          গাড়ি ভাড়া: {formatTaka(dailyVehicleRent)}
                        </div>
                      </div>

                      {/* Monthly Stats */}
                      <div className="p-2.5 bg-emerald-50/75 dark:bg-[#152647] rounded-xl border border-emerald-300 dark:border-emerald-600/60">
                        <div className="text-[10px] font-bold text-slate-700 dark:text-slate-200 mb-0.5">
                          চলতি মাসে ({reportMonth})
                        </div>
                        <div className="text-base font-black text-emerald-800 dark:text-[#22ff66] tabular-nums">
                          {toBengaliDigits(groupMonthlyTripCount)} <span className="text-xs font-semibold">টি ট্রিপ</span>
                        </div>
                        <div className="text-[11px] text-slate-800 dark:text-slate-200 mt-0.5 tabular-nums">
                          যাত্রী: {toBengaliDigits(monthlySeats)} | আয়: <strong className="text-emerald-800 dark:text-[#22ff66]">{formatTaka(monthlyAmount)}</strong>
                        </div>
                        <div className="text-[10.5px] text-slate-700 dark:text-[#5ceeff] font-bold mt-0.5 tabular-nums">
                          গাড়ি ভাড়া: {formatTaka(monthlyVehicleRent)}
                        </div>
                      </div>
                    </div>

                    {/* Direct WhatsApp Shareholder Report Action */}
                    {normalizeWhatsAppPhone(o.ownerPhone) && (
                      <div className="pt-1.5 border-t border-slate-200 dark:border-[#254173]">
                        <a
                          href={buildWhatsAppUrl(
                            o.ownerPhone,
                            buildOwnerWhatsAppMessage(
                              user?.company?.name || 'কাউন্টার টিকেটিং',
                              'পরিচালকভিত্তিক গাড়ির ট্রিপ ও আয় রিপোর্ট',
                              formatBengaliDate(reportDate),
                              {
                                ownerName: o.ownerName,
                                ownerPhone: o.ownerPhone,
                                vehicles: o.vehicles.map((v) => v.regNo),
                                tripCount: groupDailyTripCount,
                                bookedSeats: dailySeats,
                                seatFare: dailySeatFare,
                                cargoFare: dailyCargo,
                                totalFare: dailyAmount,
                                customLines: [
                                  `গাড়ি ভাড়া (আপ+ডাউন): ${formatTaka(dailyVehicleRent)}`,
                                  `চলতি মাস (${reportMonth}) মোট ট্রিপ: ${toBengaliDigits(groupMonthlyTripCount)} টি`,
                                  `মাসিক আয়: ${formatTaka(monthlyAmount)} | মাসিক গাড়ি ভাড়া: ${formatTaka(monthlyVehicleRent)}`,
                                ],
                              }
                            )
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full py-2 px-3 vms-seatplan-btn rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <MessageCircle className="w-4 h-4 text-emerald-700 dark:text-[#22ff66]" />
                          <span>হোয়াটসঅ্যাপে হিসাব পাঠান ({o.ownerPhone})</span>
                        </a>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Add / Edit Vehicle Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 flex flex-col max-h-[92dvh] sm:max-h-[88dvh] overflow-hidden">
            <div className="shrink-0 px-4 py-3 vms-seatplan-route-header">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                {editingVehicle ? 'গাড়ি ও পরিচালকের তথ্য সম্পাদনা' : 'নতুন গাড়ি ও পরিচালক সংযোজন'}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-white/15 rounded-lg cursor-pointer"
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

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-xs font-bold text-slate-800">
                      গাড়ি নাম্বার * {!editingVehicle && <span className="text-[#1d4ed8] font-semibold">(কমা দিয়ে একসাথে একাধিক)</span>}
                    </label>
                    {!editingVehicle && parsedRegTokens.length > 0 && (
                      <span className="px-2 py-0.5 rounded bg-[#eff6ff] border border-[#bfdbfe] text-[10px] font-extrabold text-[#1d4ed8] tabular-nums">
                        {toBengaliDigits(parsedRegTokens.length)} টি গাড়ি
                      </span>
                    )}
                  </div>
                  {editingVehicle ? (
                    <input
                      type="text"
                      value={regNo ?? ''}
                      onChange={(e) => setRegNo(e.target.value)}
                      placeholder="যেমন: ৯০১৪ অথবা ঢাকা মেট্রো-ব-১৫-৪২০১"
                      className="w-full px-3 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-bold outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                      required
                    />
                  ) : (
                    <>
                      <textarea
                        rows={2}
                        value={regNo ?? ''}
                        onChange={(e) => setRegNo(e.target.value)}
                        placeholder="কমা দিয়ে একসাথে লিখুন, যেমন: ৯০১৪, ৯০১৫, ৯১১৭"
                        className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-bold outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                        required
                      />
                      {parsedRegTokens.length > 1 && (
                        <div className="flex flex-wrap gap-1 mt-1.5">
                          {parsedRegTokens.map((tok, i) => (
                            <span
                              key={`${tok}-${i}`}
                              className="px-2 py-0.5 rounded-md bg-[#eff6ff] border border-[#bfdbfe] text-[10.5px] font-bold text-[#1e3a8a]"
                            >
                              {tok}
                            </span>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Shareholder Group Quick Selector & Name Input */}
                <div className="p-3 rounded-xl bg-[#f8fafc] border border-slate-200 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-bold text-slate-800">
                      পরিচালক গ্রুপ ও নাম *
                    </label>
                    {ownerStats.length > 0 && (
                      <span className="text-[10px] font-bold text-[#1d4ed8]">
                        মোট {toBengaliDigits(ownerStats.length)}টি গ্রুপ
                      </span>
                    )}
                  </div>

                  {ownerStats.length > 0 && (
                    <div>
                      <select
                        value={
                          ownerStats.some((o) => o.ownerName === ownerName.trim())
                            ? ownerName.trim()
                            : '__NEW__'
                        }
                        onChange={(e) => {
                          const selectedName = e.target.value;
                          if (selectedName === '__NEW__') {
                            setOwnerName('');
                            setOwnerPhone('');
                          } else {
                            const matched = ownerStats.find((o) => o.ownerName === selectedName);
                            if (matched) {
                              setOwnerName(matched.ownerName);
                              setOwnerPhone(matched.ownerPhone || '');
                            }
                          }
                        }}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                      >
                        <option value="__NEW__">+ নতুন পরিচালক গ্রুপ তৈরি করুন</option>
                        {ownerStats.map((o) => (
                          <option key={o.ownerName} value={o.ownerName}>
                            {o.ownerName} ({toBengaliDigits(o.vehicles.length)} টি গাড়ি)
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        পরিচালকের নাম *
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                          <User className="w-3.5 h-3.5" />
                        </div>
                        <input
                          type="text"
                          value={ownerName ?? ''}
                          onChange={(e) => setOwnerName(e.target.value)}
                          placeholder="যেমন: কানন ভুইয়া"
                          className="w-full pl-8 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 font-bold outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                          required
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        মোবাইল নম্বর <span className="text-slate-400 font-normal">(ঐচ্ছিক)</span>
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                          <Phone className="w-3.5 h-3.5" />
                        </div>
                        <input
                          type="tel"
                          value={ownerPhone ?? ''}
                          onChange={(e) => setOwnerPhone(e.target.value)}
                          placeholder="01711-000000"
                          className="w-full pl-8 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 font-bold font-mono outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Driver Name Field */}
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    ড্রাইভারের নাম (ইউজার ও সুপারভাইজার তালিকা থেকে)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setDriverSearch('');
                        setIsDriverPopupOpen(true);
                      }}
                      className="flex-1 px-3 py-2.5 bg-[#f8fafc] hover:bg-white border border-slate-200 hover:border-[#1d4ed8] rounded-xl text-xs font-bold flex items-center justify-between gap-2 text-left transition-all cursor-pointer focus:ring-2 focus:ring-[#1d4ed8] outline-none"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Truck className="w-4 h-4 text-[#1d4ed8] shrink-0" />
                        <span className={`truncate ${driverName ? 'text-slate-900' : 'text-slate-400 font-medium'}`}>
                          {driverName || 'পপআপ লিস্ট থেকে ড্রাইভার নির্বাচন করুন'}
                        </span>
                      </span>
                      <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                    </button>
                    {driverName && (
                      <button
                        type="button"
                        onClick={() => setDriverName('')}
                        className="p-2.5 bg-[#f8fafc] hover:bg-red-50 text-red-600 border border-slate-200 rounded-xl transition-colors cursor-pointer"
                        title="ড্রাইভারের নাম মুছুন"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5">
                    সিট প্ল্যান কনফিগারেশন (Seat Capacity) *
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {VALID_SEAT_CAPACITIES.map((cap) => (
                      <button
                        key={cap}
                        type="button"
                        onClick={() => {
                          setSeatCapacity(cap);
                          if (!supportsEngineCover(cap)) {
                            setHasEngineCoverSeats(false);
                          }
                        }}
                        className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                          seatCapacity === cap
                            ? 'bg-[#eff6ff] border-[#1d4ed8] text-slate-900 ring-2 ring-[#1d4ed8]/20'
                            : 'bg-[#f8fafc] border-slate-200 text-slate-700 hover:bg-white'
                        }`}
                      >
                        <div className="font-bold text-xs tabular-nums">{toBengaliDigits(cap)} সিট বাস</div>
                        <div className="text-[10px] text-slate-600 leading-snug mt-0.5">
                          {getSeatPlanDescription(cap)}
                        </div>
                      </button>
                    ))}
                  </div>

                  {/* Engine Cover Tick Option (E-1 to E-6 for ALL Seat Plans 40/42/44/45/46) */}
                  <label
                    className={`mt-2.5 flex items-start gap-2.5 p-3 rounded-xl border transition-all cursor-pointer ${
                      hasEngineCoverSeats
                        ? 'bg-[#eff6ff] border-[#1d4ed8]'
                        : 'bg-[#f8fafc] border-slate-200 hover:bg-white'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={hasEngineCoverSeats}
                      onChange={(e) => setHasEngineCoverSeats(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-[#1d4ed8] rounded cursor-pointer"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-slate-900">
                        ইঞ্জিন কাভার সিট যুক্ত করুন (+৬ সিট: E-1 থেকে E-6)
                      </div>
                      <p className="text-[10.5px] text-slate-600 mt-0.5 leading-snug">
                        সকল আসন বিন্যাসের (৪০, ৪২, ৪৪, ৪৫, ৪৬) জন্য প্রযোজ্য · টিক দিলে ইঞ্জিনের ওপর ২×৩ গ্রিডে ৬টি বুকিংযোগ্য সিট বসবে (মোট{' '}
                        {toBengaliDigits(getEffectiveSeatCapacity(seatCapacity, hasEngineCoverSeats))} সিট)।
                      </p>
                    </div>
                  </label>
                </div>
              </div>

              <div className="shrink-0 px-4 py-3 bg-[#eff6ff] border-t border-[#bfdbfe] flex items-center justify-end gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2.5 min-h-[44px] bg-white hover:bg-[#f8fafc] border border-slate-200 text-[#1e3a8a] rounded-xl text-xs font-bold cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  className="flex-1 sm:flex-none px-5 py-2.5 min-h-[44px] vms-seatplan-btn rounded-xl text-xs font-bold cursor-pointer transition-all"
                >
                  {editingVehicle ? 'গাড়ির তথ্য আপডেট করুন' : 'নতুন গাড়ি সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Driver Popup List Modal */}
      {isModalOpen && isDriverPopupOpen && (
        <div
          className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setIsDriverPopupOpen(false)}
        >
          <div
            className="bg-white rounded-t-2xl sm:rounded-2xl max-w-sm w-full shadow-2xl border border-[#b6c5d8] flex flex-col max-h-[85dvh] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="shrink-0 px-4 py-3 vms-seatplan-route-header">
              <div className="flex items-center gap-2 min-w-0">
                <Truck className="w-4 h-4 text-[#0284c7] dark:text-[#5ceeff] shrink-0" />
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">ড্রাইভারের তালিকা</h4>
                  <p className="text-[10px] text-slate-600 dark:text-slate-300 truncate">
                    মোট {toBengaliDigits(drivers.length)} জন ড্রাইভার
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsDriverPopupOpen(false)}
                className="p-1.5 text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-white/15 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="shrink-0 p-3 border-b border-slate-200 bg-[#f8fafc]">
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                  <Search className="w-3.5 h-3.5" />
                </div>
                <input
                  type="text"
                  value={driverSearch}
                  onChange={(e) => setDriverSearch(e.target.value)}
                  placeholder="ড্রাইভারের নাম খুঁজুন..."
                  className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 font-bold outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                  autoFocus
                />
              </div>
            </div>

            <div className="overflow-y-auto overscroll-contain flex-1 p-3 space-y-1.5">
              {filteredPopupDrivers.length === 0 ? (
                <div className="py-6 px-3 text-center space-y-2.5 bg-[#f8fafc] rounded-xl border border-slate-200">
                  <p className="text-xs text-slate-500 font-medium">
                    {drivers.length === 0
                      ? 'ইউজার ও সুপারভাইজার পেইজের ড্রাইভার তালিকায় কোনো নাম পাওয়া যায়নি।'
                      : 'খুঁজে পাওয়া যায়নি।'}
                  </p>
                  {driverSearch.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        setDriverName(driverSearch.trim());
                        setIsDriverPopupOpen(false);
                      }}
                      className="px-3 py-2 min-h-[40px] vms-seatplan-btn rounded-xl text-xs font-bold cursor-pointer"
                    >
                      "{driverSearch.trim()}" ব্যবহার করুন
                    </button>
                  )}
                </div>
              ) : (
                filteredPopupDrivers.map((d) => {
                  const isSelected = driverName.trim().toLowerCase() === d.name.trim().toLowerCase();
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => {
                        setDriverName(d.name);
                        setIsDriverPopupOpen(false);
                      }}
                      className={`w-full px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-[#eff6ff] border-[#1d4ed8] text-slate-900 ring-1 ring-[#1d4ed8]/30'
                          : 'bg-white border-slate-200 hover:bg-[#f8fafc] hover:border-[#1d4ed8] text-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                            isSelected ? 'vms-seatplan-block text-slate-900 dark:text-[#00e5ff]' : 'bg-[#f8fafc] text-[#1d4ed8]'
                          }`}
                        >
                          <Truck className="w-3.5 h-3.5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold truncate">{d.name}</div>
                          {typeof d.totalTrips === 'number' && d.totalTrips > 0 && (
                            <div className="text-[10px] text-slate-500">
                              মোট ট্রিপ: {toBengaliDigits(d.totalTrips)} টি
                            </div>
                          )}
                        </div>
                      </div>
                      {isSelected && <Check className="w-4 h-4 text-[#1d4ed8] shrink-0" />}
                    </button>
                  );
                })
              )}
            </div>

            {driverName && (
              <div className="shrink-0 px-4 py-2.5 bg-[#eff6ff] border-t border-[#bfdbfe] flex justify-between items-center pb-[max(0.625rem,env(safe-area-inset-bottom))]">
                <span className="text-[11px] text-slate-600 truncate">
                  নির্বাচিত: <strong className="text-slate-900">{driverName}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setDriverName('');
                    setIsDriverPopupOpen(false);
                  }}
                  className="px-3 py-1.5 text-[11px] font-bold text-red-600 hover:bg-red-50 rounded-lg cursor-pointer shrink-0 transition-colors"
                >
                  নির্বাচন মুছুন
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Seat Map Preview Modal */}
      {previewVehicle && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-lg w-full shadow-2xl border border-[#b6c5d8] flex flex-col max-h-[92dvh] sm:max-h-[88dvh] overflow-hidden">
            <div className="shrink-0 px-4 py-3 vms-seatplan-route-header">
              <div className="min-w-0">
                <h3 className="font-bold text-sm sm:text-base text-slate-900 dark:text-white truncate">{previewVehicle.regNo}</h3>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                  পরিচালক: {previewVehicle.ownerName || 'সাধারণ'} | আসন সংখ্যা:{' '}
                  {toBengaliDigits(getEffectiveSeatCapacity(previewVehicle.seatCapacity, previewVehicle.hasEngineCoverSeats))} সিট
                  {previewVehicle.hasEngineCoverSeats && supportsEngineCover(previewVehicle.seatCapacity)
                    ? ` (${toBengaliDigits(previewVehicle.seatCapacity)} + ৬ ইঞ্জিন)`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewVehicle(null)}
                className="p-1.5 text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-white/15 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain p-4">
              <SeatMap
                seatCapacity={previewVehicle.seatCapacity}
                hasEngineCoverSeats={Boolean(previewVehicle.hasEngineCoverSeats)}
                bookedSeats={[]}
                selectedSeats={[]}
                onSeatToggle={() => {}}
                counters={[]}
                readOnly={true}
              />
            </div>

            <div className="shrink-0 px-4 py-2.5 bg-[#eff6ff] border-t border-[#bfdbfe] flex justify-end pb-[max(0.625rem,env(safe-area-inset-bottom))]">
              <button
                type="button"
                onClick={() => setPreviewVehicle(null)}
                className="px-5 py-2 min-h-[44px] vms-seatplan-btn rounded-xl text-xs font-bold cursor-pointer"
              >
                বন্ধ করুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Inline Vehicle Delete Confirmation Modal */}
      {confirmDeleteVehicle && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-md w-full shadow-2xl border border-[#b6c5d8] overflow-hidden">
            <div className="px-4 py-3 vms-seatplan-route-header">
              <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-rose-600 dark:text-[#ff4d6d]" />
                <span>গাড়ি মুছে ফেলা নিশ্চিত করুন</span>
              </h3>
              <button
                type="button"
                onClick={() => !deletingVehicle && setConfirmDeleteVehicle(null)}
                className="p-1.5 text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-white/15 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs text-slate-800 dark:text-slate-200">
              <p className="leading-relaxed">
                আপনি কি নিশ্চিত যে <strong className="font-mono">{confirmDeleteVehicle.regNo}</strong> (পরিচালক:{' '}
                <strong>{confirmDeleteVehicle.ownerName || 'সাধারণ'}</strong>) গাড়িটি স্থায়ীভাবে মুছে ফেলতে চান?
              </p>
            </div>

            <div className="px-4 py-3 bg-[#f8fafc] dark:bg-[#0f1d36] border-t border-slate-200 dark:border-[#2b4a82] flex items-center justify-end gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <button
                type="button"
                disabled={deletingVehicle}
                onClick={() => setConfirmDeleteVehicle(null)}
                className="px-4 py-2 min-h-[42px] bg-white hover:bg-slate-100 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={deletingVehicle}
                onClick={executeDeleteVehicle}
                className="px-4 py-2 min-h-[42px] bg-[#be123c] hover:bg-[#9f1239] text-white rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deletingVehicle ? 'মুছে ফেলা হচ্ছে...' : 'স্থায়ীভাবে মুছুন'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
