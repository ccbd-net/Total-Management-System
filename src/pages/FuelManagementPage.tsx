import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
import { api } from '../services/api.ts';
import type { FuelEntry, FuelSettings, Vehicle } from '../types/index.ts';
import {
  toBengaliDigits,
  getTodayDhakaDate,
  formatTaka,
  formatBengaliDate,
  formatTime12Hour,
  getNowDhakaTime12h,
} from '../utils/formatters.ts';
import {
  combineRouteNames,
  downloadElementAsPDF,
  generateElementPngFile,
  printElementById,
  shareFilesWithFallback,
} from '../utils/pdfGenerator.ts';
import { stripRouteNumberPrefix } from '../utils/routeSort.ts';
import { sortVehiclesAscending, sortSupervisorsBengali } from '../utils/sortUtils.ts';
import {
  buildOwnerWhatsAppMessage,
  buildWhatsAppUrl,
  formatSignedFuelCostDiff,
  normalizeRegNo,
  type OwnerReportSummaryItem,
} from '../utils/whatsapp.ts';
import { OwnerWhatsAppModal } from '../components/OwnerWhatsAppModal.tsx';
import { DateInput } from '../components/DateInput.tsx';
import { resolveCompanyPrintLogoUrl } from '../utils/brandAssets.ts';
import {
  Fuel,
  Calendar,
  Search,
  RefreshCw,
  Printer,
  Download,
  Share2,
  Plus,
  X,
  Edit2,
  Trash2,
  CheckCircle2,
  Bus,
  Save,
  Check,
  MessageCircle,
} from 'lucide-react';

interface PendingTrip {
  reconciliationId?: string;
  vehicleId: string;
  vehicleRegNo: string;
  operationalDate: string;
  fullRoute: string;
  totalKm: number;
  mileage: number;
  expectedFuelLiters: number;
  supervisor: string;
  driver: string;
  isNightHoldMatch?: boolean;
}

// Helper to get Bengali day of week
function getBengaliDayOfWeek(dateStr: string): string {
  try {
    const d = new Date(dateStr);
    const days = ['রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার', 'শনিবার'];
    const idx = isNaN(d.getDay()) ? 0 : d.getDay();
    return days[idx];
  } catch {
    return 'সোমবার';
  }
}

// Helper to format 12h time consistently
function formatBengaliTime(timeStr?: string): string {
  return formatTime12Hour(timeStr || '10:13 AM', true);
}

export const FuelManagementPage: React.FC = () => {
  const { user, canManageFuel, canDeleteFuelEntries } = useAuth();
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);

  // Settings
  const [fuelSettings, setFuelSettings] = useState<FuelSettings>({
    commonMileage: 4,
    fuelPricePerLiter: 135.4,
  });
  const [tempMileage, setTempMileage] = useState<number>(4);
  const [tempFuelPrice, setTempFuelPrice] = useState<number>(135.4);
  const [settingsSaving, setSettingsSaving] = useState<boolean>(false);

  // Dates & Filter
  const [startDate, setStartDate] = useState<string>('2026-11-01');
  const [endDate, setEndDate] = useState<string>(getTodayDhakaDate());
  const [quickFilter, setQuickFilter] = useState<string>('today');
  const [searchTerm, setSearchTerm] = useState<string>('');

  // Data
  const [fuelEntries, setFuelEntries] = useState<FuelEntry[]>([]);
  const [pendingTrips, setPendingTrips] = useState<PendingTrip[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [vehiclesList, setVehiclesList] = useState<{ id: string; regNo: string }[]>([]);
  const [supervisorsList, setSupervisorsList] = useState<string[]>([]);
  const [driversList, setDriversList] = useState<string[]>([]);
  const [showWhatsAppModal, setShowWhatsAppModal] = useState<boolean>(false);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);

  // Modal Form State
  const [formDate, setFormDate] = useState<string>(getTodayDhakaDate());
  const [formTime, setFormTime] = useState<string>('7:14 PM');
  const [formVehicleRegNo, setFormVehicleRegNo] = useState<string>('');
  const [formSupervisor, setFormSupervisor] = useState<string>('');
  const [formDriver, setFormDriver] = useState<string>('');
  const [formRoute, setFormRoute] = useState<string>('মাদারীপুর - ঢাকা - মাদারীপুর');
  const [formTotalKm, setFormTotalKm] = useState<number>(255);
  const [formMileage, setFormMileage] = useState<number>(4);
  const [formActualLiters, setFormActualLiters] = useState<string>('');
  const [formReconciliationId, setFormReconciliationId] = useState<string | undefined>(undefined);
  const [toastMessage, setToastMessage] = useState<string>('');
  const [modalError, setModalError] = useState<string>('');

  const printSheetRef = useRef<HTMLDivElement>(null);

  // Clock in header (12-hour Asia/Dhaka)
  const [currentTimeBST, setCurrentTimeBST] = useState<string>(() => getNowDhakaTime12h(true, true));
  useEffect(() => {
    const updateTime = () => {
      setCurrentTimeBST(getNowDhakaTime12h(true, true));
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  // Show Toast
  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(''), 3500);
  };

  // Load Settings, Vehicles, Supervisors, Drivers
  const loadInitialMeta = async () => {
    try {
      const [settRes, vehRes, supRes, drvRes] = await Promise.all([
        api.getFuelSettings(),
        api.getVehicles(),
        api.getSupervisors(),
        api.getDrivers(),
      ]);

      if (settRes?.settings) {
        setFuelSettings(settRes.settings);
        setTempMileage(settRes.settings.commonMileage || 4);
        setTempFuelPrice(settRes.settings.fuelPricePerLiter || 135.4);
      }

      if (vehRes?.vehicles) {
        const sortedVehicles = sortVehiclesAscending(vehRes.vehicles);
        setVehicles(sortedVehicles);
        setVehiclesList(
          sortedVehicles.map((v) => ({
            id: v.id,
            regNo: v.regNo.replace('ঢাকা মেট্রো-ব ', '').trim(),
          }))
        );
      }

      if (supRes?.supervisors) {
        setSupervisorsList(
          sortSupervisorsBengali(supRes.supervisors.map((s) => s.name.split('(')[0].trim()))
        );
      }

      if (drvRes?.drivers) {
        setDriversList(drvRes.drivers.map((d) => d.name.split('(')[0].trim()));
      }
    } catch (err) {
      console.error('Failed to load initial fuel metadata:', err);
    }
  };

  // Fetch Fuel Entries & Reconciled Candidates
  const fetchFuelData = async () => {
    setLoading(true);
    try {
      // 1. Fetch Fuel Entries
      const entryRes = await api.getFuelEntries({
        startDate: quickFilter === 'all' ? undefined : startDate,
        endDate: quickFilter === 'all' ? undefined : endDate,
      });
      const entries = entryRes?.entries || [];
      setFuelEntries(entries);

      // 2. Fetch Reconciled Pairs for endDate (target operational day)
      const reconRes = await api.getReconciliationCandidates(endDate);
      const pairs = reconRes?.pairs || [];

      // Filter only reconciled full trips
      const fullTrips = pairs.filter(
        (p: any) => p.reconciliationStatus === 'reconciled' || (p.upTrip && p.downTrip)
      );

      // A trip is pending fuel if no fuel entry matches its vehicleRegNo and date
      const existingVehicleFuelDates = new Set(
        entries.map((e) => `${e.vehicleRegNo}_${e.date}`)
      );

      const pendingList: PendingTrip[] = [];
      fullTrips.forEach((p: any) => {
        const cleanRegNo = p.vehicleRegNo.replace('ঢাকা মেট্রো-ব ', '').trim();
        const tripDate = p.existingReconciliation?.operationalDate || endDate;
        const key = `${cleanRegNo}_${tripDate}`;

        // Also check raw regNo
        const keyRaw = `${p.vehicleRegNo}_${tripDate}`;

        if (!existingVehicleFuelDates.has(key) && !existingVehicleFuelDates.has(keyRaw)) {
          const upDist = p.upDistanceKm || 125;
          const downDist = p.downDistanceKm || 130;
          const totalKm = p.totalDistanceKm || (upDist + downDist);
          const fullRoute = combineRouteNames(p.upRouteName, p.downRouteName);
          const mileage = fuelSettings.commonMileage || 4;
          const expectedLiters = Number((totalKm / mileage).toFixed(1));

          pendingList.push({
            reconciliationId: p.existingReconciliation?.id || `recon-${cleanRegNo}`,
            vehicleId: p.vehicleId,
            vehicleRegNo: cleanRegNo,
            operationalDate: tripDate,
            fullRoute,
            totalKm,
            mileage,
            expectedFuelLiters: expectedLiters,
            supervisor: p.supervisor || 'রিয়াজ',
            driver: p.driver || 'মামুন শরীফ',
            isNightHoldMatch: p.isNightHoldMatch,
          });
        }
      });

      setPendingTrips(pendingList);
    } catch (err) {
      console.error('Failed to fetch fuel data:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadInitialMeta();
  }, []);

  useEffect(() => {
    fetchFuelData();
  }, [startDate, endDate, quickFilter]);

  // Quick Filter Handler
  const handleQuickFilterChange = (filter: string) => {
    setQuickFilter(filter);
    const today = getTodayDhakaDate();
    if (filter === 'today') {
      setStartDate(today);
      setEndDate(today);
    } else if (filter === 'yesterday') {
      const d = new Date();
      d.setDate(d.getDate() - 1);
      const yesterday = d.toISOString().split('T')[0];
      setStartDate(yesterday);
      setEndDate(yesterday);
    } else if (filter === 'week') {
      const d = new Date();
      d.setDate(d.getDate() - 7);
      setStartDate(d.toISOString().split('T')[0]);
      setEndDate(today);
    } else if (filter === 'month') {
      const d = new Date();
      d.setDate(d.getDate() - 30);
      setStartDate(d.toISOString().split('T')[0]);
      setEndDate(today);
    } else if (filter === 'all') {
      setStartDate('2026-01-01');
      setEndDate(today);
    }
  };

  // Save Settings
  const handleSaveSettings = async () => {
    setSettingsSaving(true);
    try {
      const res = await api.saveFuelSettings({
        commonMileage: Number(tempMileage) || 4,
        fuelPricePerLiter: Number(tempFuelPrice) || 135.4,
      });
      if (res?.settings) {
        setFuelSettings(res.settings);
        showToast('তেলের নির্ধারিত মাইলেজ ও মূল্য সংরক্ষিত হয়েছে!');
        fetchFuelData();
      }
    } catch (err) {
      console.error('Failed to save fuel settings:', err);
      showToast('সেটিংস সংরক্ষণ ব্যর্থ হয়েছে!');
    } finally {
      setSettingsSaving(false);
    }
  };

  // Open Modal for "লিটার দিন" on a Reconciled Trip
  const handleOpenFuelModalForPendingTrip = (trip: PendingTrip) => {
    setEditingEntryId(null);
    setFormDate(trip.operationalDate);
    setFormTime(getNowDhakaTime12h(false, false));
    setFormVehicleRegNo(trip.vehicleRegNo);
    setFormSupervisor(trip.supervisor);
    setFormDriver(trip.driver);
    setFormRoute(trip.fullRoute);
    setFormTotalKm(trip.totalKm);
    setFormMileage(trip.mileage || fuelSettings.commonMileage || 4);
    setFormActualLiters('');
    setFormReconciliationId(trip.reconciliationId);
    setIsModalOpen(true);
  };

  // Open Modal for New Custom Entry (+ ফুয়েল এন্ট্রি button)
  const handleOpenNewEntryModal = () => {
    setEditingEntryId(null);
    setFormDate(endDate || getTodayDhakaDate());
    setFormTime(getNowDhakaTime12h(false, false));
    setFormVehicleRegNo(vehiclesList[0]?.regNo || '০১৬৩');
    setFormSupervisor(supervisorsList[0] || 'রিয়াজ');
    setFormDriver(driversList[0] || 'মামুন শরীফ');
    setFormRoute('মাদারীপুর - ঢাকা - মাদারীপুর');
    setFormTotalKm(250);
    setFormMileage(fuelSettings.commonMileage || 4);
    setFormActualLiters('');
    setFormReconciliationId(undefined);
    setIsModalOpen(true);
  };

  // Open Modal for Editing an existing entry
  const handleEditEntry = (entry: FuelEntry) => {
    setEditingEntryId(entry.id);
    setFormDate(entry.date);
    setFormTime(formatTime12Hour(entry.time || '10:13 AM', false));
    setFormVehicleRegNo(entry.vehicleRegNo);
    setFormSupervisor(entry.supervisor);
    setFormDriver(entry.driver);
    setFormRoute(entry.route);
    setFormTotalKm(entry.totalKm);
    setFormMileage(entry.mileage || fuelSettings.commonMileage || 4);
    setFormActualLiters(String(entry.actualFuelLiters));
    setFormReconciliationId(entry.reconciliationId);
    setIsModalOpen(true);
  };

  // Delete Entry
  const handleDeleteEntry = async (id: string, regNo: string) => {
    if (!window.confirm(`আপনি কি নিশ্চিতভাবে ${regNo} গাড়ির ফুয়েল রেকর্ডটি মুছে ফেলতে চান?`)) {
      return;
    }
    try {
      await api.deleteFuelEntry(id);
      showToast(`${regNo} গাড়ির ফুয়েল এন্ট্রি মুছে ফেলা হয়েছে।`);
      fetchFuelData();
    } catch (err) {
      console.error('Error deleting entry:', err);
      showToast('এন্ট্রি মুছতে সমস্যা হয়েছে!');
    }
  };

  // Dynamic calculations inside modal
  const computedExpectedLiters = useMemo(() => {
    const km = Number(formTotalKm) || 0;
    const mil = Number(formMileage) || 1;
    return Number((km / mil).toFixed(1));
  }, [formTotalKm, formMileage]);

  const computedExpectedCost = useMemo(() => {
    const rate = fuelSettings.fuelPricePerLiter || 135.4;
    return Math.round(computedExpectedLiters * rate);
  }, [computedExpectedLiters, fuelSettings.fuelPricePerLiter]);

  const computedTotalMoney = useMemo(() => {
    const liters = parseFloat(formActualLiters) || 0;
    const rate = fuelSettings.fuelPricePerLiter || 135.4;
    return Math.round(liters * rate);
  }, [formActualLiters, fuelSettings.fuelPricePerLiter]);

  const computedFuelDifference = useMemo(() => {
    const liters = parseFloat(formActualLiters) || 0;
    const diff = liters - computedExpectedLiters;
    return Number(diff.toFixed(1));
  }, [formActualLiters, computedExpectedLiters]);

  const computedCostDifference = useMemo(() => {
    // নির্ধারিত মূল্য - প্রদানকৃত মূল্য = +/- মূল্য
    return computedExpectedCost - computedTotalMoney;
  }, [computedExpectedCost, computedTotalMoney]);

  const getFuelEntryCosts = (entry: FuelEntry) => {
    const rate = Number(entry.fuelRatePerLiter) || fuelSettings.fuelPricePerLiter || 135.4;
    const expectedCost =
      entry.expectedFuelCost !== undefined && entry.expectedFuelCost !== null
        ? Math.round(Number(entry.expectedFuelCost))
        : Math.round((Number(entry.expectedFuelLiters) || 0) * rate);
    const actualCost =
      Number(entry.totalCost) || Math.round((Number(entry.actualFuelLiters) || 0) * rate);
    const costDiff =
      entry.fuelCostDifference !== undefined && entry.fuelCostDifference !== null
        ? Math.round(Number(entry.fuelCostDifference))
        : expectedCost - actualCost;
    return { expectedCost, actualCost, costDiff };
  };

  // Save Modal Form
  const handleSaveModalEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');
    const actualLitersNum = parseFloat(formActualLiters);
    if (isNaN(actualLitersNum) || actualLitersNum <= 0) {
      setModalError('অনুগ্রহ করে তেলের সঠিক পরিমাণ (লিটার) লিখুন।');
      return;
    }

    const dayName = getBengaliDayOfWeek(formDate);
    const rate = fuelSettings.fuelPricePerLiter || 135.4;
    const totalCost = Math.round(actualLitersNum * rate);
    const expectedFuelCost = Math.round(computedExpectedLiters * rate);
    const fuelCostDifference = expectedFuelCost - totalCost;
    const fuelDiff = Number((actualLitersNum - computedExpectedLiters).toFixed(1));

    try {
      if (editingEntryId) {
        await api.updateFuelEntry(editingEntryId, {
          date: formDate,
          dayOfWeek: dayName,
          time: formTime,
          vehicleRegNo: formVehicleRegNo,
          direction: 'আপ-ডাউন',
          route: formRoute,
          supervisor: formSupervisor,
          driver: formDriver,
          totalKm: formTotalKm,
          mileage: formMileage,
          expectedFuelLiters: computedExpectedLiters,
          actualFuelLiters: actualLitersNum,
          fuelRatePerLiter: rate,
          totalCost,
          expectedFuelCost,
          fuelCostDifference,
          fuelDifference: fuelDiff,
        });
        showToast('ফুয়েল এন্ট্রি সফলভাবে আপডেট হয়েছে!');
      } else {
        const nextSerial = toBengaliDigits(String(fuelEntries.length + 1).padStart(2, '0'));
        await api.createFuelEntry({
          companyId: user?.companyId,
          reconciliationId: formReconciliationId,
          serialNo: nextSerial,
          date: formDate,
          dayOfWeek: dayName,
          time: formTime,
          vehicleRegNo: formVehicleRegNo,
          direction: 'আপ-ডাউন',
          route: formRoute,
          supervisor: formSupervisor,
          driver: formDriver,
          totalKm: formTotalKm,
          mileage: formMileage,
          expectedFuelLiters: computedExpectedLiters,
          actualFuelLiters: actualLitersNum,
          fuelRatePerLiter: rate,
          totalCost,
          expectedFuelCost,
          fuelCostDifference,
          fuelDifference: fuelDiff,
        });
        showToast(`গাড়ি ${formVehicleRegNo} এ ${actualLitersNum} লিটার তেল সফলভাবে যুক্ত হয়েছে!`);
      }

      setIsModalOpen(false);
      fetchFuelData();
    } catch (err) {
      console.error('Failed to save fuel entry:', err);
      setModalError('এন্ট্রি সংরক্ষণ করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।');
    }
  };

  // Filtered Fuel Entries for search
  const filteredFuelEntries = useMemo(() => {
    if (!searchTerm.trim()) return fuelEntries;
    const q = searchTerm.toLowerCase().trim();
    return fuelEntries.filter(
      (e) =>
        e.vehicleRegNo.toLowerCase().includes(q) ||
        e.driver.toLowerCase().includes(q) ||
        e.supervisor.toLowerCase().includes(q) ||
        e.route.toLowerCase().includes(q)
    );
  }, [fuelEntries, searchTerm]);

  const fuelTotals = useMemo(() => {
    return filteredFuelEntries.reduce(
      (acc, entry) => {
        const costs = getFuelEntryCosts(entry);
        acc.km += Number(entry.totalKm) || 0;
        acc.expectedLiters += Number(entry.expectedFuelLiters) || 0;
        acc.actualLiters += Number(entry.actualFuelLiters) || 0;
        acc.expectedCost += costs.expectedCost;
        acc.actualCost += costs.actualCost;
        acc.costDiff += costs.costDiff;
        return acc;
      },
      { km: 0, expectedLiters: 0, actualLiters: 0, expectedCost: 0, actualCost: 0, costDiff: 0 }
    );
  }, [filteredFuelEntries, fuelSettings.fuelPricePerLiter]);

  const ownerMapByReg = useMemo(() => {
    const m = new Map<string, Vehicle>();
    vehicles.forEach((v) => m.set(normalizeRegNo(v.regNo), v));
    return m;
  }, [vehicles]);

  const whatsappOwnerItems: OwnerReportSummaryItem[] = useMemo(() => {
    const grouped = new Map<
      string,
      {
        ownerName: string;
        ownerPhone: string;
        vehicles: Set<string>;
        tripCount: number;
        expectedCost: number;
        actualCost: number;
        costDiff: number;
        lines: string[];
      }
    >();

    filteredFuelEntries.forEach((entry) => {
      const veh = ownerMapByReg.get(normalizeRegNo(entry.vehicleRegNo));
      const ownerName = veh?.ownerName?.trim() || 'সাধারণ মালিক';
      const ownerPhone = veh?.ownerPhone || '';
      const costs = getFuelEntryCosts(entry);

      if (!grouped.has(ownerName)) {
        grouped.set(ownerName, {
          ownerName,
          ownerPhone,
          vehicles: new Set(),
          tripCount: 0,
          expectedCost: 0,
          actualCost: 0,
          costDiff: 0,
          lines: [],
        });
      }
      const g = grouped.get(ownerName)!;
      g.vehicles.add(entry.vehicleRegNo);
      if (!g.ownerPhone && ownerPhone) g.ownerPhone = ownerPhone;
      g.tripCount += 1;
      g.expectedCost += costs.expectedCost;
      g.actualCost += costs.actualCost;
      g.costDiff += costs.costDiff;
      g.lines.push(
        `${entry.vehicleRegNo} (${formatBengaliDate(entry.date)}): নির্ধারিত ${formatTaka(costs.expectedCost)}, প্রদান ${formatTaka(costs.actualCost)}, +/- ${formatSignedFuelCostDiff(costs.costDiff)}`
      );
    });

    return Array.from(grouped.values()).map((g) => ({
      ownerName: g.ownerName,
      ownerPhone: g.ownerPhone,
      vehicles: Array.from(g.vehicles),
      tripCount: g.tripCount,
      totalFare: g.actualCost,
      fuelExpectedCost: g.expectedCost,
      fuelActualCost: g.actualCost,
      fuelCostDiff: g.costDiff,
      customLines: g.lines,
    }));
  }, [filteredFuelEntries, ownerMapByReg, fuelSettings.fuelPricePerLiter]);

  // Handle Export / Print
  const handlePrint = () => {
    printElementById('printable-fuel-log-sheet', `ফুয়েল লগ — ${formatBengaliDate(startDate)}`, 'A4-landscape');
  };

  const handleDownloadPDF = async () => {
    try {
      await downloadElementAsPDF(
        'printable-fuel-log-sheet',
        `Fuel-Logbook-${startDate}-to-${endDate}.pdf`,
        'landscape'
      );
    } catch (err) {
      console.error('PDF error:', err);
      printElementById('printable-fuel-log-sheet', `ফুয়েল লগ — ${formatBengaliDate(startDate)}`, 'A4-landscape');
    }
  };

  const handleShare = async () => {
    try {
      const file = await generateElementPngFile(
        'printable-fuel-log-sheet',
        `Fuel-Logbook-${startDate}-to-${endDate}.png`,
        'a4',
        'landscape'
      );
      const res = await shareFilesWithFallback(file, {
        title: `ফুয়েল লগ — ${formatBengaliDate(startDate)}`,
      });
      if (res === 'shared') {
        showToast('ফুয়েল লগ ইমেজ সফলভাবে শেয়ার হয়েছে!');
      } else if (res === 'downloaded') {
        showToast('ফুয়েল লগ ইমেজ ডাউনলোড হয়েছে! WhatsApp-এ সরাসরি Attach করুন।');
      }
    } catch {
      showToast('ফুয়েল লগ ইমেজ তৈরি করা যায়নি।');
    }
  };

  return (
    <div className="space-y-3 text-slate-800">
      <div className="space-y-3 print:hidden">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-5 right-5 z-50 bg-[#1e3a8a] border border-[#1e40af] text-white px-4 py-2 rounded-xl shadow-lg flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#93c5fd]" />
          <span className="font-bold text-xs">{toastMessage}</span>
        </div>
      )}

      {/* Compact Excel Top Header Card */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="bg-[#1d4ed8] px-3 py-2 text-white flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Fuel className="w-4 h-4 shrink-0 text-[#bfdbfe]" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xs sm:text-sm font-bold leading-tight text-white">ফুয়েল লগ ও ডিজেল হিসাব শীট</h1>
                <span className="text-[10px] font-mono bg-white/15 border border-white/25 text-[#dbeafe] px-1.5 py-0.5 rounded">{currentTimeBST}</span>
              </div>
              <p className="hidden sm:block text-[10px] text-[#dbeafe] leading-tight">
                তেলের ব্যবহার, মাইলেজ ও খরচের সঠিক হিসাব
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => {
                setRefreshing(true);
                fetchFuelData();
              }}
              disabled={refreshing}
              className="p-1.5 rounded-lg bg-[#1e40af] hover:bg-[#1d4ed8] border border-[#3b82f6]/40 text-white transition-colors cursor-pointer"
              title="রিফ্রেশ করুন"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
            {canManageFuel && (
              <button
                onClick={handleOpenNewEntryModal}
                className="px-2.5 py-1 bg-[#1d4ed8] hover:bg-[#1e40af] text-white font-extrabold text-[11px] rounded-lg flex items-center gap-1 shadow-2xs transition-colors cursor-pointer border border-[#1e40af]"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>ফুয়েল এন্ট্রি</span>
              </button>
            )}
          </div>
        </div>

        {/* Compact Date Filter & Export Bar */}
        <div className="p-2 bg-[#f8fafc] dark:bg-[#09111f] flex flex-col lg:flex-row lg:items-center justify-between gap-1.5">
          <div className="grid grid-cols-[1fr_auto] sm:flex sm:items-center gap-1.5 w-full lg:w-auto">
            <div className="flex items-center justify-between sm:justify-start gap-1 bg-white dark:bg-[#0b1424] border border-slate-200 dark:border-[#1e3358] rounded-lg px-2 h-8 text-[11px] text-slate-900 dark:text-white min-w-0">
              <Calendar className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#38bdf8] shrink-0" />
              <DateInput
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setQuickFilter('custom');
                }}
                className="bg-transparent border-none text-[11px] focus:outline-hidden font-bold min-w-0 w-full sm:w-auto"
              />
              <span className="text-slate-400 font-bold shrink-0">–</span>
              <DateInput
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setQuickFilter('custom');
                }}
                className="bg-transparent border-none text-[11px] focus:outline-hidden font-bold min-w-0 w-full sm:w-auto"
              />
            </div>

            <select
              value={quickFilter}
              onChange={(e) => handleQuickFilterChange(e.target.value)}
              className="h-8 text-[11px] bg-white dark:bg-[#0b1424] border border-slate-200 dark:border-[#1e3358] rounded-lg px-2 text-slate-900 dark:text-white font-bold focus:outline-hidden focus:ring-2 focus:ring-[#1d4ed8] shrink-0"
            >
              <option value="today">আজ</option>
              <option value="yesterday">গতকাল</option>
              <option value="week">এই সপ্তাহ</option>
              <option value="month">এই মাস</option>
              <option value="all">সকল</option>
            </select>
          </div>

          <div className="grid grid-cols-4 sm:flex sm:items-center gap-1.5 w-full lg:w-auto">
            <button
              type="button"
              onClick={() => setShowWhatsAppModal(true)}
              className="h-8 px-2 bg-teal-600 hover:bg-teal-700 text-white text-[10.5px] font-bold rounded-lg flex items-center justify-center gap-1 transition-colors cursor-pointer border border-teal-500 whitespace-nowrap"
              title="মালিকদের হোয়াটসঅ্যাপে পাঠান"
            >
              <MessageCircle className="w-3 h-3 shrink-0" />
              <span>WA মালিক</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="h-8 px-2 bg-[#1d4ed8] hover:bg-[#1e40af] text-white text-[10.5px] font-bold rounded-lg flex items-center justify-center gap-1 border border-[#1e40af] transition-colors cursor-pointer whitespace-nowrap"
              title="শুধু টেবিল প্রিন্ট করুন"
            >
              <Printer className="w-3 h-3 shrink-0" />
              <span>প্রিন্ট</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadPDF}
              className="h-8 px-2 bg-rose-600 hover:bg-rose-700 text-white text-[10.5px] font-bold rounded-lg flex items-center justify-center gap-1 transition-colors cursor-pointer border border-rose-500 whitespace-nowrap"
              title="শুধু টেবিল পিডিএফ ডাউনলোড"
            >
              <Download className="w-3 h-3 shrink-0" />
              <span>PDF</span>
            </button>
            <button
              type="button"
              onClick={handleShare}
              className="h-8 px-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg border border-emerald-500 transition-colors cursor-pointer flex items-center justify-center gap-1 text-[10.5px] font-bold whitespace-nowrap"
              title="শেয়ার"
            >
              <Share2 className="w-3 h-3 shrink-0" />
              <span>শেয়ার</span>
            </button>
          </div>
        </div>
      </div>

      {/* "তেলের নির্ধারিত হিসাব" Compact Config Strip */}
      <div className="bg-white dark:bg-[#0b1424] border border-slate-200 dark:border-[#192944] rounded-xl overflow-hidden shadow-2xs">
        <div className="p-2 sm:px-3 flex flex-col md:flex-row md:items-center justify-between gap-2 bg-[#f8fafc] dark:bg-[#09111f]">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-[#1d4ed8] text-white flex items-center justify-center shrink-0">
              <Fuel className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-xs font-bold text-slate-900 dark:text-white">তেলের নির্ধারিত হিসাব</h2>
              <p className="text-[10px] text-slate-600 dark:text-slate-400">
                সকল সমন্বিত ট্রিপে তেলের প্রাক্কলন ও মূল্য গণনায় ব্যবহৃত
              </p>
            </div>
          </div>

          <div className="grid grid-cols-[1fr_1fr_auto] sm:flex items-end gap-1.5 w-full md:w-auto">
            <div className="min-w-0">
              <label className="block text-[10px] text-slate-700 dark:text-slate-300 font-bold mb-0.5 truncate">
                মাইলেজ (কিমি/লি.)
              </label>
              <input
                type="number"
                step="0.1"
                min="1"
                value={tempMileage}
                disabled={!canManageFuel}
                onChange={(e) => setTempMileage(parseFloat(e.target.value) || 0)}
                className="w-full sm:w-24 h-8 bg-white dark:bg-[#0b1424] border border-slate-200 dark:border-[#1e3358] rounded-lg px-2 text-xs font-bold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-[#1d4ed8] disabled:opacity-70"
              />
            </div>

            <div className="min-w-0">
              <label className="block text-[10px] text-slate-700 dark:text-slate-300 font-bold mb-0.5 truncate">
                মূল্য (৳/লি.)
              </label>
              <input
                type="number"
                step="0.1"
                min="1"
                value={tempFuelPrice}
                disabled={!canManageFuel}
                onChange={(e) => setTempFuelPrice(parseFloat(e.target.value) || 0)}
                className="w-full sm:w-24 h-8 bg-white dark:bg-[#0b1424] border border-slate-200 dark:border-[#1e3358] rounded-lg px-2 text-xs font-bold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-[#1d4ed8] disabled:opacity-70"
              />
            </div>

            {canManageFuel && (
              <button
                onClick={handleSaveSettings}
                disabled={settingsSaving}
                className="h-8 px-3 bg-[#1d4ed8] hover:bg-[#1e40af] text-white font-bold text-[11px] rounded-lg shadow-2xs transition-colors flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                {settingsSaving ? (
                  <RefreshCw className="w-3 h-3 animate-spin" />
                ) : (
                  <Save className="w-3 h-3" />
                )}
                <span>সংরক্ষণ</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Section 1: "সমন্বিত ট্রিপ — তেল দেওয়া বাকি" */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="bg-[#1e3a8a] px-3 py-2 text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-xs font-bold">সমন্বিত ট্রিপ — তেল দেওয়া বাকি</h2>
            <span className="px-1.5 py-0.5 vms-info-chip text-[10px] font-bold font-mono">
              {toBengaliDigits(pendingTrips.length)}
            </span>
          </div>
          <span className="hidden sm:inline text-[10px] text-[#dbeafe]">
            লিটার বসালে টাকা অটো হিসাব হবে
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse min-w-[750px]">
            <thead>
              <tr className="bg-[#1d4ed8] text-white font-bold border-b border-[#1e40af]">
                <th className="py-1.5 px-2 text-center border-r border-blue-600/60">তারিখ</th>
                <th className="py-1.5 px-2 text-center border-r border-blue-600/60">গাড়ি নাম্বার</th>
                <th className="py-1.5 px-2 border-r border-blue-600/60">পূর্ণ রুট</th>
                <th className="py-1.5 px-2 text-center border-r border-blue-600/60">মোট কিমি</th>
                <th className="py-1.5 px-2 text-center border-r border-blue-600/60">মাইলেজ</th>
                <th className="py-1.5 px-2 text-center border-r border-blue-600/60">নির্ধারিত ফুয়েল</th>
                <th className="py-1.5 px-2 border-r border-blue-600/60">সুপারভাইজার</th>
                <th className="py-1.5 px-2 border-r border-blue-600/60">ড্রাইভার</th>
                <th className="py-1.5 px-2 text-center border-r border-blue-600/60">স্ট্যাটাস</th>
                <th className="py-1.5 px-2 text-center">একশন</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {pendingTrips.length > 0 ? (
                pendingTrips.map((trip) => (
                  <tr key={trip.vehicleId || trip.vehicleRegNo} className="odd:bg-white even:bg-[#f1f5f9] hover:bg-[#eff6ff] transition-colors">
                    <td className="py-1.5 px-2 text-center font-medium text-slate-800 border-r border-slate-200 whitespace-nowrap">
                      {formatBengaliDate(trip.operationalDate)}
                    </td>
                    <td className="py-1.5 px-2 text-center font-bold text-slate-900 border-r border-slate-200">
                      {trip.vehicleRegNo}
                    </td>
                    <td className="py-1.5 px-2 font-semibold text-slate-800 border-r border-slate-200">
                      {trip.fullRoute}
                    </td>
                    <td className="py-1.5 px-2 text-center font-mono font-bold text-slate-900 border-r border-slate-200">
                      {toBengaliDigits(trip.totalKm)}
                    </td>
                    <td className="py-1.5 px-2 text-center font-mono font-bold text-slate-800 border-r border-slate-200">
                      {toBengaliDigits(trip.mileage)}
                    </td>
                    <td className="py-1.5 px-2 text-center font-mono font-bold text-[#1d4ed8] border-r border-slate-200">
                      {toBengaliDigits(trip.expectedFuelLiters)} লিটার
                    </td>
                    <td className="py-1.5 px-2 text-slate-800 font-medium border-r border-slate-200">{trip.supervisor}</td>
                    <td className="py-1.5 px-2 text-slate-800 font-medium border-r border-slate-200">{trip.driver}</td>
                    <td className="py-1.5 px-2 text-center border-r border-slate-200">
                      <span className="px-2 py-0.5 vms-info-chip text-[11px] font-bold">
                        সমন্বিত
                      </span>
                    </td>
                    <td className="py-1.5 px-2 text-center">
                      {canManageFuel ? (
                        <button
                          onClick={() => handleOpenFuelModalForPendingTrip(trip)}
                          className="px-2.5 py-1 bg-[#1d4ed8] hover:bg-[#1e40af] text-white font-bold text-[11px] rounded-lg shadow-xs flex items-center gap-1 mx-auto transition-colors cursor-pointer"
                        >
                          <Fuel className="w-3 h-3" />
                          <span>লিটার দিন</span>
                        </button>
                      ) : (
                        <span className="px-2 py-0.5 vms-info-chip text-[10px] font-semibold">
                          ভিউ-ওনলি
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={10} className="p-6 text-center text-slate-500 text-xs">
                    কোনো সমন্বিত ট্রিপে তেল দেওয়া বাকি নেই। সকল গাড়িতে তেল এন্ট্রি সম্পন্ন হয়েছে।
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Section 2: "ফুয়েল এন্ট্রি" Table (Saved Entries) */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="bg-[#1d4ed8] px-3 py-2 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-xs font-bold">ফুয়েল এন্ট্রি লগ শীট</h2>
            <span className="px-1.5 py-0.5 vms-info-chip text-[10px] font-bold font-mono">
              {toBengaliDigits(filteredFuelEntries.length)}
            </span>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-[#1d4ed8] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="গাড়ি বা নাম দিয়ে খুঁজুন..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-8 pr-2.5 py-1 text-[11px] bg-white/95 text-slate-900 border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-white/70"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse min-w-[960px]">
            <thead>
              <tr className="bg-[#1d4ed8] text-white font-bold border-b border-[#1e40af]">
                <th className="py-1.5 px-2 text-center border-r border-blue-600/60 w-10">ক্রম</th>
                <th className="py-1.5 px-2 text-center border-r border-blue-600/60">তারিখ ও সময়</th>
                <th className="py-1.5 px-2 text-center border-r border-blue-600/60">গাড়ি নাম্বার</th>
                <th className="py-1.5 px-2 border-r border-blue-600/60">রুট</th>
                <th className="py-1.5 px-2 border-r border-blue-600/60">সুপারভাইজার</th>
                <th className="py-1.5 px-2 border-r border-blue-600/60">ড্রাইভার</th>
                <th className="py-1.5 px-2 text-center border-r border-blue-600/60">মোট কিমি</th>
                <th className="py-1.5 px-2 text-center border-r border-blue-600/60">নির্ধারিত (লি.)</th>
                <th className="py-1.5 px-2 text-center border-r border-blue-600/60">প্রদানকৃত (লি.)</th>
                <th className="py-1.5 px-2 text-right border-r border-blue-600/60 bg-[#1e40af]">নির্ধারিত মূল্য</th>
                <th className="py-1.5 px-2 text-right border-r border-blue-600/60 bg-[#1e40af]">প্রদানকৃত মূল্য</th>
                <th className="py-1.5 px-2 text-right border-r border-blue-600/60 bg-[#1e3a8a]">+/- মূল্য</th>
                <th className="py-1.5 px-2 text-center border-r border-blue-600/60">ফুয়েল +/- (লি.)</th>
                <th className="py-1.5 px-2 text-center w-[72px]">একশন</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 font-medium text-slate-800">
              {filteredFuelEntries.length > 0 ? (
                filteredFuelEntries.map((entry, idx) => {
                  const serialBn = entry.serialNo || toBengaliDigits(String(idx + 1).padStart(2, '0'));
                  const diff = entry.fuelDifference;
                  const diffColor =
                    diff > 0
                      ? 'bg-[#fef5df] text-[#7c3f06] border-[#f4bf5e]'
                      : diff < 0
                      ? 'bg-[#effbe0] text-[#365314] border-[#a3d977]'
                      : 'bg-[#e2faf4] text-[#0f594d] border-[#5dd3b8]';
                  const diffText = diff > 0 ? `+${diff}` : `${diff}`;
                  const costs = getFuelEntryCosts(entry);
                  const costDiffColor =
                    costs.costDiff < 0
                      ? 'bg-[#fef5df] text-[#7c3f06] border-[#f4bf5e]'
                      : costs.costDiff > 0
                      ? 'bg-[#effbe0] text-[#365314] border-[#a3d977]'
                      : 'bg-[#e2faf4] text-[#0f594d] border-[#5dd3b8]';
                  const vehOwner = ownerMapByReg.get(normalizeRegNo(entry.vehicleRegNo));
                  const ownerWaUrl = vehOwner?.ownerPhone
                    ? buildWhatsAppUrl(
                        vehOwner.ownerPhone,
                        buildOwnerWhatsAppMessage(
                          user?.company?.name || 'পরিবহন সার্ভিস',
                          'ফুয়েল লগ হিসাব',
                          formatBengaliDate(entry.date),
                          {
                            ownerName: vehOwner.ownerName || 'মালিক',
                            ownerPhone: vehOwner.ownerPhone,
                            vehicles: [entry.vehicleRegNo],
                            tripCount: 1,
                            totalFare: costs.actualCost,
                            fuelExpectedCost: costs.expectedCost,
                            fuelActualCost: costs.actualCost,
                            fuelCostDiff: costs.costDiff,
                            customLines: [
                              `রুট: ${stripRouteNumberPrefix(entry.route)}`,
                              `মোট কিমি: ${toBengaliDigits(entry.totalKm)} কিমি`,
                              `নির্ধারিত ফুয়েল: ${toBengaliDigits(entry.expectedFuelLiters)} লি.`,
                              `প্রদানকৃত ফুয়েল: ${toBengaliDigits(entry.actualFuelLiters)} লি.`,
                            ],
                          }
                        )
                      )
                    : '';

                  return (
                    <tr key={entry.id} className="odd:bg-white even:bg-[#f1f5f9] hover:bg-[#eff6ff] transition-colors">
                      <td className="py-1.5 px-2 text-center font-mono font-bold text-slate-600 border-r border-slate-200">
                        {serialBn}
                      </td>
                      <td className="py-1.5 px-2 text-center border-r border-slate-200">
                        <div className="flex flex-col items-center gap-0.5 leading-tight">
                          <span className="font-bold text-slate-900 whitespace-nowrap">
                            {formatBengaliDate(entry.date)}
                          </span>
                          <span className="text-[10px] text-slate-600 font-semibold whitespace-nowrap">
                            {entry.dayOfWeek || getBengaliDayOfWeek(entry.date)}
                          </span>
                          <span className="text-[10px] text-[#1d4ed8] font-mono font-bold whitespace-nowrap">
                            {formatBengaliTime(entry.time)}
                          </span>
                        </div>
                      </td>
                      <td className="py-1.5 px-2 text-center font-bold text-slate-900 whitespace-nowrap border-r border-slate-200">
                        <span className="inline-flex items-center gap-1">
                          <Bus className="w-3.5 h-3.5 text-[#1d4ed8]" />
                          <span>{entry.vehicleRegNo}</span>
                        </span>
                      </td>
                      <td className="py-1.5 px-2 font-semibold text-slate-800 border-r border-slate-200">
                        {stripRouteNumberPrefix(entry.route)}
                      </td>
                      <td className="py-1.5 px-2 text-slate-700 border-r border-slate-200">{entry.supervisor}</td>
                      <td className="py-1.5 px-2 text-slate-700 border-r border-slate-200">{entry.driver}</td>
                      <td className="py-1.5 px-2 text-center font-mono font-bold text-slate-900 border-r border-slate-200">
                        {toBengaliDigits(entry.totalKm)}
                      </td>
                      <td className="py-1.5 px-2 text-center font-mono font-bold text-slate-700 border-r border-slate-200">
                        {toBengaliDigits(entry.expectedFuelLiters)}
                      </td>
                      <td className="py-1.5 px-2 text-center font-mono font-extrabold text-[#1d4ed8] border-r border-slate-200">
                        {toBengaliDigits(entry.actualFuelLiters)}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono font-semibold text-slate-800 tabular-nums whitespace-nowrap border-r border-slate-200">
                        {formatTaka(costs.expectedCost)}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono font-bold text-slate-950 tabular-nums whitespace-nowrap border-r border-slate-200">
                        {formatTaka(costs.actualCost)}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums whitespace-nowrap border-r border-slate-200">
                        <span
                          className={`px-2 py-0.5 rounded-md font-bold text-[11px] border ${costDiffColor}`}
                        >
                          {formatSignedFuelCostDiff(costs.costDiff)}
                        </span>
                      </td>
                      <td className="py-1.5 px-2 text-center font-mono border-r border-slate-200">
                        <span
                          className={`px-2 py-0.5 rounded-md font-bold text-[11px] border ${diffColor}`}
                        >
                          {toBengaliDigits(diffText)}
                        </span>
                      </td>
                      <td className="py-1.5 px-1.5 text-center w-[72px]">
                        <div className="flex flex-col gap-1 items-stretch">
                          {ownerWaUrl && (
                            <a
                              href={ownerWaUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="w-full px-1.5 py-0.5 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded text-[10px] font-bold transition-colors inline-flex items-center justify-center gap-1"
                              title={`মালিককে (${vehOwner?.ownerName || ''}) হোয়াটসঅ্যাপে পাঠান`}
                            >
                              <MessageCircle className="w-2.5 h-2.5" />
                              <span>WA</span>
                            </a>
                          )}
                          {canManageFuel && (
                            <>
                              <button
                                onClick={() => handleEditEntry(entry)}
                                className="w-full px-1.5 py-0.5 text-[#1d4ed8] bg-[#eff6ff] hover:bg-[#dbeafe] border border-[#bfdbfe] rounded text-[10px] font-bold transition-colors cursor-pointer inline-flex items-center justify-center gap-1"
                                title="সম্পাদনা করুন"
                              >
                                <Edit2 className="w-2.5 h-2.5" />
                                <span>এডিট</span>
                              </button>
                              {canDeleteFuelEntries && (
                                <button
                                  onClick={() => handleDeleteEntry(entry.id, entry.vehicleRegNo)}
                                  className="w-full px-1.5 py-0.5 text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded text-[10px] font-bold transition-colors cursor-pointer inline-flex items-center justify-center gap-1"
                                  title="মুছে ফেলুন"
                                >
                                  <Trash2 className="w-2.5 h-2.5" />
                                  <span>ডিলিট</span>
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={14} className="p-8 text-center text-slate-500 text-xs">
                    কোনো ফুয়েল এন্ট্রি পাওয়া যায়নি।
                  </td>
                </tr>
              )}
            </tbody>
            {filteredFuelEntries.length > 0 && (
              <tfoot>
                <tr className="bg-[#eff6ff] border-t-2 border-[#bfdbfe] font-extrabold text-[#1e3a8a]">
                  <td colSpan={6} className="py-1.5 px-2 text-right border-r border-[#bfdbfe]">
                    সর্বমোট ({toBengaliDigits(filteredFuelEntries.length)} টি এন্ট্রি):
                  </td>
                  <td className="py-1.5 px-2 text-center font-mono border-r border-[#bfdbfe]">{toBengaliDigits(fuelTotals.km)}</td>
                  <td className="py-1.5 px-2 text-center font-mono border-r border-[#bfdbfe]">{toBengaliDigits(fuelTotals.expectedLiters.toFixed(1))}</td>
                  <td className="py-1.5 px-2 text-center font-mono text-[#1d4ed8] border-r border-[#bfdbfe]">{toBengaliDigits(fuelTotals.actualLiters.toFixed(1))}</td>
                  <td className="py-1.5 px-2 text-right font-mono tabular-nums whitespace-nowrap border-r border-[#bfdbfe]">{formatTaka(fuelTotals.expectedCost)}</td>
                  <td className="py-1.5 px-2 text-right font-mono text-[#1e3a8a] tabular-nums whitespace-nowrap border-r border-[#bfdbfe]">{formatTaka(fuelTotals.actualCost)}</td>
                  <td
                    className={`py-1.5 px-2 text-right font-mono tabular-nums whitespace-nowrap border-r border-[#bfdbfe] ${
                      fuelTotals.costDiff < 0
                        ? 'text-[#dc2626]'
                        : fuelTotals.costDiff > 0
                        ? 'text-[#16a34a]'
                        : 'text-[#1d4ed8]'
                    }`}
                  >
                    {formatSignedFuelCostDiff(fuelTotals.costDiff)}
                  </td>
                  <td
                    className={`py-1.5 px-2 text-center font-mono tabular-nums border-r border-[#bfdbfe] ${
                      fuelTotals.actualLiters - fuelTotals.expectedLiters > 0
                        ? 'text-[#dc2626]'
                        : fuelTotals.actualLiters - fuelTotals.expectedLiters < 0
                        ? 'text-[#16a34a]'
                        : 'text-[#1d4ed8]'
                    }`}
                  >
                    {toBengaliDigits(
                      (fuelTotals.actualLiters - fuelTotals.expectedLiters > 0 ? '+' : '') +
                        (fuelTotals.actualLiters - fuelTotals.expectedLiters).toFixed(1)
                    )} লি.
                  </td>
                  <td className="py-1.5 px-2 text-center text-[10px] text-[#1e3a8a]">
                    নির্ধারিত − প্রদানকৃত
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-slate-200 bg-[#f8fafc] flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-600">
          <div>
            মোট <span className="font-bold text-slate-900">{toBengaliDigits(filteredFuelEntries.length)}</span> টি এন্ট্রি
          </div>
          <div className="text-slate-700 font-medium">
            হিসাব সূত্র: নির্ধারিত তেলের মূল্য − প্রদানকৃত তেলের মূল্য = +/- মূল্য
          </div>
        </div>
      </div>

      {/* Footer Branding */}
      <div className="text-center text-xs text-slate-500 pt-2 pb-6">
        © 2026 Trip & Fuel Logbook &nbsp;•&nbsp; Powered by Data&Code
      </div>

      {/* ======================================================== */}
      {/* "নতুন ফুয়েল এন্ট্রি" Modal (Exact match with Screenshot 1) */}
      {/* ======================================================== */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4 backdrop-blur-xs">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden border border-slate-200 flex flex-col max-h-[92dvh] sm:max-h-[88dvh]">
            {/* Sticky Modal Header */}
            <div className="shrink-0 px-4 py-3 bg-[#1d4ed8] text-white flex items-center justify-between gap-2">
              <h3 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
                <Fuel className="w-4 h-4 text-[#bfdbfe]" />
                <span>{editingEntryId ? 'ফুয়েল এন্ট্রি পরিবর্তন করুন' : 'নতুন ফুয়েল এন্ট্রি'}</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-lg text-[#dbeafe] hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Form with scrollable body + sticky bottom footer */}
            <form onSubmit={handleSaveModalEntry} className="flex-1 flex flex-col min-h-0 overflow-hidden text-xs text-slate-900">
              <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-3.5">
                {/* Row 1: Date & Time */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-800 mb-1">তারিখ</label>
                    <DateInput
                      value={formDate}
                      onChange={(e) => setFormDate(e.target.value)}
                      className="w-full bg-[#f8fafc] border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold text-slate-900 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#1d4ed8]"
                      required
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-800 mb-1">সময়</label>
                    <input
                      type="text"
                      value={formTime}
                      onChange={(e) => setFormTime(e.target.value)}
                      placeholder="e.g. 7:14 PM"
                      className="w-full bg-[#f8fafc] border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold text-slate-900 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#1d4ed8]"
                      required
                    />
                  </div>
                </div>

                {/* Row 2: Bengali Day Name */}
                <div className="bg-[#f8fafc] border border-slate-200 rounded-lg px-3 py-1.5 font-bold text-slate-800 text-xs">
                  বার: {getBengaliDayOfWeek(formDate)}
                </div>

                {/* Row 3: Vehicle Number */}
                <div>
                  <label className="block font-bold text-slate-800 mb-1">গাড়ি নাম্বার</label>
                  <select
                    value={formVehicleRegNo}
                    onChange={(e) => setFormVehicleRegNo(e.target.value)}
                    className="w-full bg-[#f8fafc] border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold text-slate-900 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#1d4ed8]"
                    required
                  >
                    {vehiclesList.length > 0 ? (
                      vehiclesList.map((v) => (
                        <option key={v.id} value={v.regNo}>
                          {v.regNo}
                        </option>
                      ))
                    ) : (
                      <option value={formVehicleRegNo}>{formVehicleRegNo}</option>
                    )}
                  </select>
                </div>

                {/* Row 4 & 5: Supervisor & Driver */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-800 mb-1">সুপারভাইজার</label>
                    <select
                      value={formSupervisor}
                      onChange={(e) => setFormSupervisor(e.target.value)}
                      className="w-full bg-[#f8fafc] border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold text-slate-900 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#1d4ed8]"
                      required
                    >
                      {supervisorsList.length > 0 ? (
                        supervisorsList.map((s, idx) => (
                          <option key={idx} value={s}>
                            {s}
                          </option>
                        ))
                      ) : (
                        <option value={formSupervisor}>{formSupervisor}</option>
                      )}
                    </select>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-800 mb-1">ড্রাইভার</label>
                    <select
                      value={formDriver}
                      onChange={(e) => setFormDriver(e.target.value)}
                      className="w-full bg-[#f8fafc] border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold text-slate-900 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#1d4ed8]"
                      required
                    >
                      {driversList.length > 0 ? (
                        driversList.map((d, idx) => (
                          <option key={idx} value={d}>
                            {d}
                          </option>
                        ))
                      ) : (
                        <option value={formDriver}>{formDriver}</option>
                      )}
                    </select>
                  </div>
                </div>

                {/* Row 6: 4 Boxes in 2x2 grid */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="bg-[#f8fafc] rounded-lg p-2.5 border border-slate-200">
                    <span className="text-[10px] text-slate-600 block font-semibold mb-0.5">
                      পূর্ণ রুট
                    </span>
                    <span className="font-extrabold text-slate-900 text-xs truncate block">
                      {stripRouteNumberPrefix(formRoute)}
                    </span>
                  </div>

                  <div className="bg-[#f8fafc] rounded-lg p-2.5 border border-slate-200">
                    <span className="text-[10px] text-slate-600 block font-semibold mb-0.5">
                      মোট কিমি
                    </span>
                    <span className="font-extrabold text-slate-900 text-xs block font-mono">
                      {toBengaliDigits(formTotalKm)}
                    </span>
                  </div>

                  <div className="bg-[#f8fafc] rounded-lg p-2.5 border border-slate-200">
                    <span className="text-[10px] text-slate-600 block font-semibold mb-0.5">
                      মাইলেজ
                    </span>
                    <input
                      type="number"
                      step="0.1"
                      min="1"
                      value={formMileage}
                      onChange={(e) => setFormMileage(parseFloat(e.target.value) || 1)}
                      className="w-full bg-white border border-slate-200 rounded px-2 py-0.5 font-mono font-bold text-xs text-slate-900 focus:ring-2 focus:ring-[#1d4ed8] outline-none"
                    />
                  </div>

                  <div className="bg-[#f8fafc] rounded-lg p-2.5 border border-slate-200">
                    <span className="text-[10px] text-slate-600 block font-semibold mb-0.5">
                      নির্ধারিত ফুয়েল
                    </span>
                    <span className="font-extrabold text-slate-900 text-xs block font-mono">
                      {toBengaliDigits(computedExpectedLiters)} লিটার
                    </span>
                  </div>
                </div>

                {/* Row 7: Actual Fuel Given (Input field) */}
                <div>
                  <label className="block font-bold text-slate-900 mb-1">
                    তেলের পরিমাণ (লিটার) *
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    placeholder="তেলের পরিমাণ লিখুন..."
                    value={formActualLiters}
                    onChange={(e) => setFormActualLiters(e.target.value)}
                    className="w-full bg-white border-2 border-[#1d4ed8] rounded-xl px-3.5 py-2.5 text-sm font-extrabold text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#1d4ed8]"
                    autoFocus
                    required
                  />
                </div>

                {/* Row 8: Auto Calculation Card */}
                <div className="bg-[#f8fafc] border border-slate-200 rounded-xl p-3 grid grid-cols-3 gap-2 text-center">
                  <div>
                    <span className="text-[10.5px] text-slate-600 block font-semibold">
                      নির্ধারিত মূল্য
                    </span>
                    <span className="text-sm font-extrabold text-slate-900 font-mono">
                      {formatTaka(computedExpectedCost)}
                    </span>
                  </div>

                  <div>
                    <span className="text-[10.5px] text-slate-600 block font-semibold">
                      প্রদানকৃত মূল্য
                    </span>
                    <span className="text-sm font-extrabold text-[#1d4ed8] font-mono">
                      {formatTaka(computedTotalMoney)}
                    </span>
                  </div>

                  <div>
                    <span className="text-[10.5px] text-slate-600 block font-semibold">
                      +/- মূল্য
                    </span>
                    <span
                      className={`inline-block px-2 py-0.5 rounded-md text-xs font-mono font-bold border ${
                        computedCostDifference < 0
                          ? 'bg-[#fef5df] text-[#7c3f06] border-[#f4bf5e]'
                          : computedCostDifference > 0
                          ? 'bg-[#effbe0] text-[#365314] border-[#a3d977]'
                          : 'bg-[#e2faf4] text-[#0f594d] border-[#5dd3b8]'
                      }`}
                    >
                      {formatSignedFuelCostDiff(computedCostDifference)}
                    </span>
                  </div>
                </div>

                {modalError && (
                  <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs font-bold text-red-700">
                    {modalError}
                  </div>
                )}
              </div>

              {/* Sticky Footer Buttons */}
              <div className="shrink-0 px-4 py-3 bg-[#f8fafc] border-t border-slate-200 flex items-center justify-end gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2.5 min-h-[44px] bg-white hover:bg-[#eff6ff] border border-slate-200 text-[#1e3a8a] rounded-xl text-xs font-bold cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  className="flex-1 sm:flex-none px-5 py-2.5 min-h-[44px] bg-[#1d4ed8] hover:bg-[#1e40af] text-white font-extrabold text-xs rounded-xl shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>এন্ট্রি সংরক্ষণ করুন</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      </div>

      {/* ======================================================== */}
      {/* Hidden Print Template for Clean Table-Only Bengali Print & PDF */}
      {/* ======================================================== */}
      <div id="printable-fuel-log-sheet" className="hidden print:block">
        <div
          style={{
            fontFamily: "'Noto Sans Bengali', 'Plus Jakarta Sans', sans-serif",
            padding: '10px',
            backgroundColor: '#ffffff',
            color: '#0f172a',
          }}
        >
          {/* Company Name + Date Only Header */}
          <div
            className="recon-print-header"
            style={{
              textAlign: 'center',
              borderBottom: '1.5px solid #0f172a',
              paddingBottom: '8px',
              marginBottom: '10px',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
              }}
            >
              <img
                src={resolveCompanyPrintLogoUrl(user?.company)}
                crossOrigin="anonymous"
                alt={user?.company?.name || 'লোগো'}
                style={{
                  width: '32px',
                  height: '32px',
                  objectFit: 'contain',
                  borderRadius: '6px',
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#ffffff',
                  flexShrink: 0,
                }}
              />
              <h1
                className="recon-company-name"
                style={{ fontSize: '19px', fontWeight: 800, margin: 0, color: '#0f172a', lineHeight: 1.35 }}
              >
                {user?.company?.name || 'কাউন্টার টিকেটিং'}
              </h1>
            </div>
            <div
              className="recon-subtitle"
              style={{ fontSize: '11px', fontWeight: 600, marginTop: '3px', color: '#334155', lineHeight: 1.4 }}
            >
              দৈনিক ট্রিপ ফুয়েল লগ ডাটাবেইজ • তারিখ: {formatBengaliDate(startDate)} থেকে {formatBengaliDate(endDate)}
            </div>
          </div>

          {/* Table with separate borders and generous cell breathing room */}
          <table
            className="report-table recon-compact-table"
            style={{
              width: '100%',
              tableLayout: 'fixed',
              borderCollapse: 'separate',
              borderSpacing: 0,
              borderTop: '1px solid #475569',
              borderLeft: '1px solid #475569',
              fontSize: '10px',
              lineHeight: 1.6,
              backgroundColor: '#ffffff',
              color: '#0f172a',
            }}
          >
            <colgroup>
              <col style={{ width: '3.5%' }} />
              <col style={{ width: '7.5%' }} />
              <col style={{ width: '6%' }} />
              <col style={{ width: '6.5%' }} />
              <col style={{ width: '13%' }} />
              <col style={{ width: '7%' }} />
              <col style={{ width: '7%' }} />
              <col style={{ width: '5%' }} />
              <col style={{ width: '6%' }} />
              <col style={{ width: '6%' }} />
              <col style={{ width: '8.5%' }} />
              <col style={{ width: '8.5%' }} />
              <col style={{ width: '8.5%' }} />
              <col style={{ width: '7%' }} />
            </colgroup>
            <thead>
              <tr style={{ backgroundColor: '#e2e8f0', textAlign: 'center', color: '#0f172a', fontWeight: 700 }}>
                <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '8px 5px', lineHeight: 1.5 }}>ক্র.</th>
                <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '8px 5px', lineHeight: 1.5 }}>তারিখ ও বার</th>
                <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '8px 5px', lineHeight: 1.5 }}>সময়</th>
                <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '8px 5px', lineHeight: 1.5 }}>গাড়ি</th>
                <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '8px 5px', lineHeight: 1.5, textAlign: 'left' }}>রুট</th>
                <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '8px 5px', lineHeight: 1.5 }}>সুপারভাইজার</th>
                <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '8px 5px', lineHeight: 1.5 }}>ড্রাইভার</th>
                <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '8px 5px', lineHeight: 1.5 }}>কিমি</th>
                <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '8px 5px', lineHeight: 1.5 }}>নির্ধারিত (লি.)</th>
                <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '8px 5px', lineHeight: 1.5 }}>প্রদান (লি.)</th>
                <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '8px 5px', lineHeight: 1.5, textAlign: 'right' }}>নির্ধারিত মূল্য</th>
                <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '8px 5px', lineHeight: 1.5, textAlign: 'right' }}>প্রদানকৃত মূল্য</th>
                <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '8px 5px', lineHeight: 1.5, textAlign: 'right' }}>+/- মূল্য</th>
                <th style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '8px 5px', lineHeight: 1.5 }}>ফুয়েল +/-</th>
              </tr>
            </thead>
            <tbody>
              {filteredFuelEntries.map((entry, idx) => {
                const costs = getFuelEntryCosts(entry);
                return (
                  <tr
                    key={entry.id}
                    style={{
                      textAlign: 'center',
                      backgroundColor: idx % 2 === 1 ? '#f8fafc' : '#ffffff',
                      color: '#0f172a',
                    }}
                  >
                    <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '7px 5px', lineHeight: 1.6, fontWeight: 700 }}>
                      {toBengaliDigits(idx + 1)}
                    </td>
                    <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '7px 5px', lineHeight: 1.6 }}>
                      <div>{formatBengaliDate(entry.date)}</div>
                      <div style={{ fontSize: '9px', color: '#475569' }}>{entry.dayOfWeek || getBengaliDayOfWeek(entry.date)}</div>
                    </td>
                    <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '7px 5px', lineHeight: 1.6 }}>
                      {formatBengaliTime(entry.time)}
                    </td>
                    <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '7px 5px', lineHeight: 1.6, fontWeight: 800 }}>
                      {entry.vehicleRegNo}
                    </td>
                    <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '7px 5px', lineHeight: 1.6, textAlign: 'left', fontWeight: 600 }}>
                      {stripRouteNumberPrefix(entry.route)}
                    </td>
                    <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '7px 5px', lineHeight: 1.6 }}>
                      {entry.supervisor}
                    </td>
                    <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '7px 5px', lineHeight: 1.6 }}>
                      {entry.driver}
                    </td>
                    <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '7px 5px', lineHeight: 1.6, fontWeight: 700 }}>
                      {toBengaliDigits(entry.totalKm)}
                    </td>
                    <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '7px 5px', lineHeight: 1.6 }}>
                      {toBengaliDigits(entry.expectedFuelLiters)}
                    </td>
                    <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '7px 5px', lineHeight: 1.6, fontWeight: 800 }}>
                      {toBengaliDigits(entry.actualFuelLiters)}
                    </td>
                    <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '7px 5px', lineHeight: 1.6, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                      {formatTaka(costs.expectedCost)}
                    </td>
                    <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '7px 5px', lineHeight: 1.6, textAlign: 'right', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                      {formatTaka(costs.actualCost)}
                    </td>
                    <td
                      style={{
                        borderRight: '1px solid #475569',
                        borderBottom: '1px solid #475569',
                        padding: '7px 5px',
                        lineHeight: 1.6,
                        textAlign: 'right',
                        fontWeight: 800,
                        fontVariantNumeric: 'tabular-nums',
                        color: costs.costDiff < 0 ? '#dc2626' : costs.costDiff > 0 ? '#16a34a' : '#1d4ed8',
                      }}
                    >
                      {formatSignedFuelCostDiff(costs.costDiff)}
                    </td>
                    <td
                      style={{
                        borderRight: '1px solid #475569',
                        borderBottom: '1px solid #475569',
                        padding: '7px 5px',
                        lineHeight: 1.6,
                        fontWeight: 800,
                        color:
                          entry.fuelDifference > 0
                            ? '#dc2626'
                            : entry.fuelDifference < 0
                            ? '#16a34a'
                            : '#1d4ed8',
                      }}
                    >
                      {toBengaliDigits(entry.fuelDifference > 0 ? `+${entry.fuelDifference}` : entry.fuelDifference)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr style={{ backgroundColor: '#e2e8f0', fontWeight: 800, textAlign: 'center', color: '#0f172a' }}>
                <td colSpan={7} style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '8px 6px', lineHeight: 1.6, textAlign: 'right' }}>
                  সর্বমোট ({toBengaliDigits(filteredFuelEntries.length)} টি এন্ট্রি):
                </td>
                <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '8px 5px', lineHeight: 1.6 }}>
                  {toBengaliDigits(fuelTotals.km)} কিমি
                </td>
                <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '8px 5px', lineHeight: 1.6 }}>
                  {toBengaliDigits(fuelTotals.expectedLiters.toFixed(1))} লি.
                </td>
                <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '8px 5px', lineHeight: 1.6 }}>
                  {toBengaliDigits(fuelTotals.actualLiters.toFixed(1))} লি.
                </td>
                <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '8px 5px', lineHeight: 1.6, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                  {formatTaka(fuelTotals.expectedCost)}
                </td>
                <td style={{ borderRight: '1px solid #475569', borderBottom: '1px solid #475569', padding: '8px 5px', lineHeight: 1.6, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                  {formatTaka(fuelTotals.actualCost)}
                </td>
                <td
                  style={{
                    borderRight: '1px solid #475569',
                    borderBottom: '1px solid #475569',
                    padding: '8px 5px',
                    lineHeight: 1.6,
                    textAlign: 'right',
                    fontVariantNumeric: 'tabular-nums',
                    color: fuelTotals.costDiff < 0 ? '#dc2626' : fuelTotals.costDiff > 0 ? '#16a34a' : '#1d4ed8',
                  }}
                >
                  {formatSignedFuelCostDiff(fuelTotals.costDiff)}
                </td>
                <td
                  style={{
                    borderRight: '1px solid #475569',
                    borderBottom: '1px solid #475569',
                    padding: '8px 5px',
                    lineHeight: 1.6,
                    fontWeight: 800,
                    color:
                      fuelTotals.actualLiters - fuelTotals.expectedLiters > 0
                        ? '#dc2626'
                        : fuelTotals.actualLiters - fuelTotals.expectedLiters < 0
                        ? '#16a34a'
                        : '#1d4ed8',
                  }}
                >
                  {toBengaliDigits(
                    (fuelTotals.actualLiters - fuelTotals.expectedLiters > 0 ? '+' : '') +
                      (fuelTotals.actualLiters - fuelTotals.expectedLiters).toFixed(1)
                  )}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      <OwnerWhatsAppModal
        isOpen={showWhatsAppModal}
        onClose={() => setShowWhatsAppModal(false)}
        companyName={user?.company?.name || 'কাউন্টার টিকেটিং'}
        reportTitle="ফুয়েল লগ ও +/- মূল্য হিসাব"
        dateLabel={`${formatBengaliDate(startDate)} থেকে ${formatBengaliDate(endDate)}`}
        items={whatsappOwnerItems}
        printableElementId="printable-fuel-log-sheet"
        printableOrientation="landscape"
      />
    </div>
  );
};
