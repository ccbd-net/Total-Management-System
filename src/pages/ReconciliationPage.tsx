import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
import { api } from '../services/api.ts';
import type { Reconciliation, Vehicle, FuelEntry, TripExpenseRecord } from '../types/index.ts';
import { formatTaka, toBengaliDigits, getTodayDhakaDate, formatBengaliDate, formatTime12Hour } from '../utils/formatters.ts';
import {
  downloadElementAsPDF,
  printElementById,
  combineRouteNames,
  calculateTimeDifference,
} from '../utils/pdfGenerator.ts';
import { OwnerWhatsAppModal } from '../components/OwnerWhatsAppModal.tsx';
import { CompleteTripModal, type CompleteTripModalTarget } from '../components/CompleteTripModal.tsx';
import { DateInput } from '../components/DateInput.tsx';
import { useDataSync } from '../hooks/useDataSync.ts';
import { resolveCompanyPrintLogoUrl } from '../utils/brandAssets.ts';
import { normalizeRegNo, type OwnerReportSummaryItem } from '../utils/whatsapp.ts';
import {
  computeTripExpenseTotal,
  evaluateTripCompleteness,
  findMatchingTripExpense,
} from '../utils/tripCompleteness.ts';
import { extractRouteNumber } from '../utils/routeSort.ts';
import {
  Scale,
  Calendar,
  CheckCircle,
  AlertCircle,
  Bus,
  RefreshCw,
  Clock,
  ShieldCheck,
  Download,
  FileSpreadsheet,
  Printer,
  FileText,
  X,
  MessageCircle,
  Receipt,
  Eye,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';

export const ReconciliationPage: React.FC = () => {
  const { user, isSystemDeveloper, isCompanyAdmin, isMasterAdmin, isModerator } = useAuth();
  const canEditExpenses = Boolean(!isSystemDeveloper && (isMasterAdmin || isModerator || isCompanyAdmin));
  const [date, setDate] = useState<string>(getTodayDhakaDate());
  const [loading, setLoading] = useState<boolean>(true);
  const [pairs, setPairs] = useState<any[]>([]);
  const [reconciliations, setReconciliations] = useState<Reconciliation[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [fuelEntries, setFuelEntries] = useState<FuelEntry[]>([]);
  const [tripExpenses, setTripExpenses] = useState<TripExpenseRecord[]>([]);
  const [reconcilingVehicleId, setReconcilingVehicleId] = useState<string | null>(null);
  const [batchReconciling, setBatchReconciling] = useState<boolean>(false);
  const [filterTab, setFilterTab] = useState<'ALL' | 'RECONCILED' | 'PENDING'>('ALL');
  const [successMsg, setSuccessMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [showPrintModal, setShowPrintModal] = useState<boolean>(false);
  const [showWhatsAppModal, setShowWhatsAppModal] = useState<boolean>(false);
  const [selectedTripTarget, setSelectedTripTarget] = useState<CompleteTripModalTarget | null>(null);
  const [expandedReconRoutes, setExpandedReconRoutes] = useState<Record<string, boolean>>({});

  const fetchReconciliationData = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [res, vRes, fRes, expRes] = await Promise.all([
        api.getReconciliationCandidates(date),
        api.getVehicles().catch(() => ({ vehicles: [] as Vehicle[] })),
        api.getFuelEntries({ date }).catch(() => ({ entries: [] as FuelEntry[] })),
        api.getTripExpenses({ date }).catch(() => ({ expenses: [] as TripExpenseRecord[] })),
      ]);
      setPairs(res.pairs);
      setReconciliations(res.existingReconciliations || []);
      setVehicles(vRes.vehicles || []);
      setFuelEntries(fRes.entries || []);
      setTripExpenses(expRes.expenses || []);
    } catch (err: any) {
      setErrorMsg(err.message || 'সমন্বয় তথ্য লোড ব্যর্থ হয়েছে।');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReconciliationData();
  }, [date]);

  useDataSync(
    useCallback(() => {
      fetchReconciliationData();
    }, [date])
  );

  const handleReconcile = async (pair: any) => {
    if (!isMasterAdmin && !isModerator && !isCompanyAdmin && !isSystemDeveloper) {
      setErrorMsg('আপনার ট্রিপ সমন্বয় করার অনুমতি নেই!');
      return;
    }

    setReconcilingVehicleId(pair.vehicleId);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      await api.saveReconciliation({
        operationalDate: date,
        vehicleId: pair.vehicleId,
        upTripId: pair.upTrip?.id,
        downTripId: pair.downTrip?.id,
        notes: pair.isNightHoldMatch ? 'নাইট-হোল্ড আপ ট্রিপের সাথে ডাউন ট্রিপ সমন্বয়' : '',
      });

      setSuccessMsg(`গাড়ি "${pair.vehicleRegNo}" এর আপ ও ডাউন ট্রিপের আর্থিক সমন্বয় সফল হয়েছে! ট্রিপ পূর্ণাঙ্গ রূপ পেয়েছে।`);
      await fetchReconciliationData();
    } catch (err: any) {
      setErrorMsg(err.message || 'সমন্বয় ব্যর্থ হয়েছে।');
    } finally {
      setReconcilingVehicleId(null);
    }
  };

  // Reconcile all ready pairs in one click
  const handleBatchReconcile = async () => {
    if (!isMasterAdmin && !isModerator && !isCompanyAdmin && !isSystemDeveloper) {
      setErrorMsg('আপনার ট্রিপ সমন্বয় করার অনুমতি নেই!');
      return;
    }

    setBatchReconciling(true);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      const res = await api.batchReconcile(date);
      setSuccessMsg(`এক ক্লিকে ${toBengaliDigits(res.count)} টি প্রস্তুত ট্রিপের সমন্বয় সফলভাবে সম্পন্ন হয়েছে! কোনো অপেক্ষমান ট্রিপ নেই।`);
      await fetchReconciliationData();
    } catch (err: any) {
      setErrorMsg(err.message || 'ব্যাচ সমন্বয় ব্যর্থ হয়েছে।');
    } finally {
      setBatchReconciling(false);
    }
  };

  // Export as downloadable Excel (CSV with UTF-8 BOM)
  const exportToExcel = () => {
    if (pairs.length === 0) {
      setErrorMsg('এক্সপোর্ট করার জন্য কোনো ট্রিপ তথ্য পাওয়া যায়নি!');
      return;
    }

    const headers = [
      'ক্রমিক নং',
      'তারিখ',
      'গাড়ি নাম্বার',
      'নাইট হোল্ড / রেগুলার ট্রিপ',
      'সময় আপ ও ডাউন',
      'সময়ের ব্যবধান (আপ সময় - ডাউন সময় = রেজাল্ট)',
      'রুট (রেজাল্ট)',
      'মোট কিলোমিটার (আপ কিমি + ডাউন কিমি = রেজাল্ট)',
      'সিট ভাড়া আদায় (৳)',
      'মালের ভাড়া (৳)',
      'মোট টাকা (সিট+মাল) (৳)',
      'আপ গাড়ি ভাড়া (৳)',
      'ডাউন গাড়ি ভাড়া (৳)',
      'মোট গাড়ি ভাড়া (৳)',
      'ট্রিপ খরচ (৳)',
      'ফুয়েল (৳)',
      'মোট ব্যয় (৳)',
      'নিট উদ্বৃত্ত (৳)',
      'পূর্ণাঙ্গতা %',
      'সুপারভাইজার',
      'ড্রাইভার',
    ];

    const rows = pairs.map((p, idx) => {
      const upTime = p.upTrip?.departureTime ? formatTime12Hour(p.upTrip.departureTime) : '-';
      const downTime = p.downTrip?.departureTime ? formatTime12Hour(p.downTrip.departureTime) : '-';
      const timeDiff = calculateTimeDifference(p.upTrip?.departureTime, p.downTrip?.departureTime, p.isNightHoldMatch);
      const combinedRoute = combineRouteNames(p.upRouteName, p.downRouteName);
      const totalKm = (p.upDistanceKm || 75) + (p.downDistanceKm || 75);
      const pf = getPairFares(p);
      const fin = getPairFinancials(p, pf);

      return [
        idx + 1,
        `"${formatBengaliDate(date)}"`,
        `"${p.vehicleRegNo || ''}"`,
        p.isNightHoldMatch ? '"নাইট হোল্ড ট্রিপ"' : '"রেগুলার ট্রিপ"',
        `"আপ: ${upTime} | ডাউন: ${downTime}"`,
        `"${timeDiff}"`,
        `"${combinedRoute}"`,
        `"${p.upDistanceKm || 75} + ${p.downDistanceKm || 75} = ${totalKm} কিমি"`,
        pf.totalSeat,
        pf.totalCargo,
        pf.combinedTotal,
        pf.upRent,
        pf.downRent,
        pf.totalRent,
        fin.operationalExpense,
        fin.fuelActualCost,
        fin.totalExpense,
        fin.netBalance,
        fin.completeness.percent,
        `"${p.supervisor || ''}"`,
        `"${p.driver || p.upTrip?.driver || p.downTrip?.driver || '-'}"`,
      ].join(',');
    });

    const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `DailyReconciliation-${date}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Backward-compatible seat/cargo fare breakdown helper per pair
  const getPairFares = (p: any) => {
    const upCargo = Math.max(0, Number(p.upCargoCollection) || 0);
    const upTotal = Math.max(0, Number(p.upCollection) || 0);
    const upSeat =
      p.upSeatCollection !== undefined && p.upSeatCollection !== null
        ? Math.max(0, Number(p.upSeatCollection) || 0)
        : Math.max(0, upTotal - upCargo);

    const downCargo = Math.max(0, Number(p.downCargoCollection) || 0);
    const downTotal = Math.max(0, Number(p.downCollection) || 0);
    const downSeat =
      p.downSeatCollection !== undefined && p.downSeatCollection !== null
        ? Math.max(0, Number(p.downSeatCollection) || 0)
        : Math.max(0, downTotal - downCargo);

    const totalSeat = upSeat + downSeat;
    const totalCargo = upCargo + downCargo;
    const combinedTotal = totalSeat + totalCargo;
    const upRent = Number(p.upVehicleRent ?? p.existingReconciliation?.upVehicleRent ?? p.upTrip?.vehicleRent ?? 0);
    const downRent = Number(p.downVehicleRent ?? p.existingReconciliation?.downVehicleRent ?? p.downTrip?.vehicleRent ?? 0);
    const totalRent = Number(p.totalVehicleRent ?? p.existingReconciliation?.totalVehicleRent ?? (upRent + downRent));
    return {
      upSeat,
      upCargo,
      upTotal: upSeat + upCargo,
      downSeat,
      downCargo,
      downTotal: downSeat + downCargo,
      totalSeat,
      totalCargo,
      combinedTotal,
      upRent,
      downRent,
      totalRent,
    };
  };

  const fuelByRegMap = useMemo(() => {
    const map = new Map<
      string,
      { expectedLiters: number; actualLiters: number; expectedCost: number; actualCost: number; hasEntry: boolean }
    >();
    fuelEntries.forEach((f) => {
      const norm = normalizeRegNo(f.vehicleRegNo);
      if (!norm) return;
      const rate = Number(f.fuelRatePerLiter) || 0;
      const expectedCost =
        f.expectedFuelCost !== undefined && f.expectedFuelCost !== null
          ? Number(f.expectedFuelCost) || 0
          : Math.round((Number(f.expectedFuelLiters) || 0) * rate);
      const actualCost = Number(f.totalCost) || Math.round((Number(f.actualFuelLiters) || 0) * rate);
      const cur = map.get(norm) || {
        expectedLiters: 0,
        actualLiters: 0,
        expectedCost: 0,
        actualCost: 0,
        hasEntry: false,
      };
      cur.expectedLiters += Number(f.expectedFuelLiters) || 0;
      cur.actualLiters += Number(f.actualFuelLiters) || 0;
      cur.expectedCost += expectedCost;
      cur.actualCost += actualCost;
      cur.hasEntry = true;
      map.set(norm, cur);
    });
    return map;
  }, [fuelEntries]);

  const getPairFinancials = (p: any, pf = getPairFares(p)) => {
    const matchedExpense = findMatchingTripExpense(tripExpenses, {
      operationalDate: date,
      vehicleId: p.vehicleId,
      vehicleRegNo: p.vehicleRegNo,
      upTripId: p.upTrip?.id,
      downTripId: p.downTrip?.id,
    });
    const operationalExpense = computeTripExpenseTotal(matchedExpense);
    const fuelSum = fuelByRegMap.get(normalizeRegNo(p.vehicleRegNo));
    const fuelActualCost = fuelSum?.actualCost || 0;
    const fuelExpectedCost = fuelSum?.expectedCost || 0;
    const fuelActualLiters = fuelSum?.actualLiters || 0;
    const fuelExpectedLiters = fuelSum?.expectedLiters || 0;
    const totalExpense = Math.round((operationalExpense + fuelActualCost + pf.totalRent) * 100) / 100;
    const netBalance = Math.round((pf.combinedTotal - totalExpense) * 100) / 100;

    const reconObj =
      p.existingReconciliation ||
      reconciliations.find((r) => r.vehicleId === p.vehicleId && r.operationalDate === date) ||
      (p.reconciliationStatus === 'reconciled' ? ({ id: 'reconciled' } as Reconciliation) : null);

    const completeness = evaluateTripCompleteness({
      upTrip: p.upTrip,
      downTrip: p.downTrip,
      upCheckerDone: Boolean(
        p.upTrip &&
          p.upTrip.checkerCounterSeats !== undefined &&
          p.upTrip.checkerRoadSeats !== undefined
      ),
      downCheckerDone: Boolean(
        p.downTrip &&
          p.downTrip.checkerCounterSeats !== undefined &&
          p.downTrip.checkerRoadSeats !== undefined
      ),
      hasFuelData: Boolean(fuelSum?.hasEntry || fuelActualCost > 0 || fuelActualLiters > 0),
      expense: matchedExpense,
      reconciliation: reconObj,
    });

    return {
      matchedExpense,
      operationalExpense,
      fuelActualCost,
      fuelExpectedCost,
      fuelActualLiters,
      fuelExpectedLiters,
      fuelCostDiff: fuelSum?.hasEntry ? fuelActualCost - fuelExpectedCost : null,
      totalExpense,
      netBalance,
      completeness,
      reconObj,
    };
  };

  const buildCompleteTarget = (p: any): CompleteTripModalTarget => {
    const pf = getPairFares(p);
    const fin = getPairFinancials(p, pf);
    return {
      operationalDate: date,
      vehicleId: p.vehicleId,
      vehicleRegNo: p.vehicleRegNo,
      vehicleOwnerName: p.upTrip?.vehicleOwnerName || p.downTrip?.vehicleOwnerName,
      upTripId: p.upTrip?.id,
      downTripId: p.downTrip?.id,
      routeMerged: combineRouteNames(p.upRouteName, p.downRouteName),
      timeDiffDisplay: calculateTimeDifference(p.upTrip?.departureTime, p.downTrip?.departureTime, p.isNightHoldMatch),
      isNightHold: Boolean(p.isNightHoldMatch),
      totalDistanceKm: (p.upDistanceKm || 75) + (p.downDistanceKm || 75),
      upBookedSeats: Number(p.upTrip?.totalBookedSeats) || 0,
      downBookedSeats: Number(p.downTrip?.totalBookedSeats) || 0,
      upSeatFare: pf.upSeat,
      upCargoFare: pf.upCargo,
      upFare: pf.upTotal,
      downSeatFare: pf.downSeat,
      downCargoFare: pf.downCargo,
      downFare: pf.downTotal,
      combinedFare: pf.combinedTotal,
      upVehicleRent: pf.upRent,
      downVehicleRent: pf.downRent,
      totalVehicleRent: pf.totalRent,
      fuelExpectedLiters: fin.fuelExpectedLiters,
      fuelActualLiters: fin.fuelActualLiters,
      fuelExpectedCost: fin.fuelExpectedCost,
      fuelActualCost: fin.fuelActualCost,
      fuelCostDiff: fin.fuelCostDiff,
      upCheckerCounter: p.upTrip?.checkerCounterSeats ?? null,
      upCheckerRoad: p.upTrip?.checkerRoadSeats ?? null,
      downCheckerCounter: p.downTrip?.checkerCounterSeats ?? null,
      downCheckerRoad: p.downTrip?.checkerRoadSeats ?? null,
      supervisorDisplay: p.supervisor || '-',
      driverDisplay: p.driver || p.upTrip?.driver || p.downTrip?.driver || '-',
      expense: fin.matchedExpense,
      reconciliationId: fin.reconObj?.id,
    };
  };

  // Grand totals & status counts
  const totalSeatCollection = pairs.reduce((sum, p) => sum + getPairFares(p).totalSeat, 0);
  const totalCargoCollection = pairs.reduce((sum, p) => sum + getPairFares(p).totalCargo, 0);
  const totalCombinedCollection = totalSeatCollection + totalCargoCollection;
  const totalAllVehicleRent = pairs.reduce((sum, p) => sum + getPairFares(p).totalRent, 0);
  const totalOperationalExpense = pairs.reduce((sum, p) => sum + getPairFinancials(p).operationalExpense, 0);
  const totalAllFuelCost = pairs.reduce((sum, p) => sum + getPairFinancials(p).fuelActualCost, 0);
  const totalGrandExpense = Math.round((totalOperationalExpense + totalAllFuelCost + totalAllVehicleRent) * 100) / 100;
  const totalNetBalance = Math.round((totalCombinedCollection - totalGrandExpense) * 100) / 100;
  const reconciledCount = pairs.filter((p) => p.reconciliationStatus === 'reconciled').length;
  const readyCount = pairs.filter((p) => p.reconciliationStatus === 'ready').length;
  const pendingCount = pairs.filter((p) => p.reconciliationStatus === 'incomplete').length;

  const filteredPairs = pairs.filter((p) => {
    if (filterTab === 'RECONCILED') return p.reconciliationStatus === 'reconciled';
    if (filterTab === 'PENDING') return p.reconciliationStatus === 'incomplete';
    return true;
  });

  const reconRouteGroups = useMemo(() => {
    const groups = new Map<string, any[]>();
    for (const p of filteredPairs) {
      const routeLabel = combineRouteNames(p.upRouteName, p.downRouteName) || 'অনির্ধারিত রুট';
      if (!groups.has(routeLabel)) groups.set(routeLabel, []);
      groups.get(routeLabel)!.push(p);
    }
    return Array.from(groups.entries())
      .map(([routeLabel, items]) => ({
        routeLabel,
        routeNumber: extractRouteNumber(routeLabel),
        items,
      }))
      .sort((a, b) => {
        if (a.routeNumber !== b.routeNumber) return a.routeNumber - b.routeNumber;
        return a.routeLabel.localeCompare(b.routeLabel, 'bn');
      });
  }, [filteredPairs]);

  const whatsappOwnerItems = useMemo<OwnerReportSummaryItem[]>(() => {
    const vehicleById = new Map<string, Vehicle>();
    const vehicleByReg = new Map<string, Vehicle>();
    vehicles.forEach((v) => {
      vehicleById.set(v.id, v);
      const norm = normalizeRegNo(v.regNo);
      if (norm) vehicleByReg.set(norm, v);
    });

    const fuelByReg = new Map<string, { expected: number; actual: number }>();
    fuelEntries.forEach((f) => {
      const norm = normalizeRegNo(f.vehicleRegNo);
      if (!norm) return;
      const rate = Number(f.fuelRatePerLiter) || 0;
      const expected =
        f.expectedFuelCost !== undefined && f.expectedFuelCost !== null
          ? Number(f.expectedFuelCost) || 0
          : Math.round((Number(f.expectedFuelLiters) || 0) * rate);
      const actual = Number(f.totalCost) || Math.round((Number(f.actualFuelLiters) || 0) * rate);
      const cur = fuelByReg.get(norm) || { expected: 0, actual: 0 };
      cur.expected += expected;
      cur.actual += actual;
      fuelByReg.set(norm, cur);
    });

    const map = new Map<
      string,
      OwnerReportSummaryItem & { _vehiclesSet: Set<string>; _hasFuel: boolean }
    >();

    pairs.forEach((p) => {
      const v = vehicleById.get(p.vehicleId) || vehicleByReg.get(normalizeRegNo(p.vehicleRegNo));
      const ownerName =
        (v?.ownerName || p.upTrip?.vehicleOwnerName || p.downTrip?.vehicleOwnerName || 'সাধারণ').trim();
      const ownerPhone = v?.ownerPhone || '';
      const pf = getPairFares(p);
      const tripSeats = (Number(p.upTrip?.totalBookedSeats) || 0) + (Number(p.downTrip?.totalBookedSeats) || 0);
      const tripCount = ((p.upTrip ? 1 : 0) + (p.downTrip ? 1 : 0)) * 0.5;

      if (!map.has(ownerName)) {
        map.set(ownerName, {
          ownerName,
          ownerPhone,
          vehicles: [],
          tripCount: 0,
          bookedSeats: 0,
          seatFare: 0,
          cargoFare: 0,
          totalFare: 0,
          fuelExpectedCost: 0,
          fuelActualCost: 0,
          fuelCostDiff: null,
          customLines: [],
          _vehiclesSet: new Set<string>(),
          _hasFuel: false,
        });
      }

      const entry = map.get(ownerName)!;
      if (!entry.ownerPhone && ownerPhone) entry.ownerPhone = ownerPhone;
      if (p.vehicleRegNo) entry._vehiclesSet.add(p.vehicleRegNo);
      entry.tripCount = Math.round((entry.tripCount + tripCount) * 10) / 10;
      entry.bookedSeats = (entry.bookedSeats || 0) + tripSeats;
      entry.seatFare = (entry.seatFare || 0) + pf.totalSeat;
      entry.cargoFare = (entry.cargoFare || 0) + pf.totalCargo;
      entry.totalFare += pf.combinedTotal;

      const routeLine = combineRouteNames(p.upRouteName, p.downRouteName);
      const fin = getPairFinancials(p, pf);
      entry.customLines?.push(
        `${p.vehicleRegNo}: ${routeLine} | আদায়: ${formatTaka(pf.combinedTotal)} | গাড়ি ভাড়া: ${formatTaka(pf.totalRent)} | ট্রিপ খরচ: ${formatTaka(fin.operationalExpense)} | নিট: ${formatTaka(fin.netBalance)}`
      );

      const fuelSum = fuelByReg.get(normalizeRegNo(p.vehicleRegNo));
      if (fuelSum && (fuelSum.actual > 0 || fuelSum.expected > 0)) {
        entry._hasFuel = true;
        entry.fuelExpectedCost = (entry.fuelExpectedCost || 0) + fuelSum.expected;
        entry.fuelActualCost = (entry.fuelActualCost || 0) + fuelSum.actual;
      }
    });

    return Array.from(map.values()).map(({ _vehiclesSet, _hasFuel, ...rest }) => ({
      ...rest,
      vehicles: Array.from(_vehiclesSet),
      fuelCostDiff: _hasFuel ? (rest.fuelExpectedCost || 0) - (rest.fuelActualCost || 0) : null,
      fuelExpectedCost: _hasFuel ? rest.fuelExpectedCost : undefined,
      fuelActualCost: _hasFuel ? rest.fuelActualCost : undefined,
    }));
  }, [pairs, vehicles, fuelEntries]);

  const handleDownloadTablePDF = async () => {
    try {
      await downloadElementAsPDF(
        'printable-reconciliation-report',
        `Trip-Reconciliation-${date}.pdf`,
        'landscape',
        'a4'
      );
    } catch (err) {
      console.error('PDF generation error:', err);
      printElementById('printable-reconciliation-report', `দৈনিক ট্রিপ রিপোর্ট — ${formatBengaliDate(date)}`, 'A4-landscape');
    }
  };

  const handlePrintTableOnly = () => {
    printElementById('printable-reconciliation-report', `দৈনিক ট্রিপ রিপোর্ট — ${formatBengaliDate(date)}`, 'A4-landscape');
  };

  const cellBorderStyle: React.CSSProperties = {
    borderRight: '1px solid #475569',
    borderBottom: '1px solid #475569',
    padding: '7px 5px',
    lineHeight: 1.6,
    verticalAlign: 'middle',
    wordBreak: 'normal',
    overflowWrap: 'break-word',
  };

  const headerCellStyle: React.CSSProperties = {
    ...cellBorderStyle,
    padding: '8px 5px',
    lineHeight: 1.5,
    fontWeight: 800,
    backgroundColor: '#e2e8f0',
    color: '#0f172a',
  };

  const renderPrintableTableNode = () => (
    <div
      id="printable-reconciliation-report"
      className="p-4 sm:p-5 overflow-y-auto flex-1 font-sans"
      style={{ backgroundColor: '#ffffff', color: '#0f172a' }}
    >
      {/* Company Name Only Header */}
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
            style={{
              fontSize: '19px',
              fontWeight: 800,
              color: '#0f172a',
              lineHeight: 1.35,
              margin: 0,
            }}
          >
            {user?.company?.name || 'কাউন্টার টিকেটিং'}
          </h1>
        </div>
        <div
          className="recon-subtitle"
          style={{
            fontSize: '11px',
            fontWeight: 600,
            color: '#334155',
            marginTop: '3px',
            lineHeight: 1.4,
          }}
        >
          দৈনিক ট্রিপ হিসাব সমন্বয় ডাটাবেইজ • তারিখ: {formatBengaliDate(date)}
        </div>
      </div>

      {/* All 16 Database Columns Compressed Cleanly With Zero Text/Border Overlap */}
      <div className="overflow-x-auto">
        <table
          className="report-table recon-compact-table"
          style={{
            width: '100%',
            tableLayout: 'fixed',
            borderCollapse: 'separate',
            borderSpacing: 0,
            borderTop: '1px solid #475569',
            borderLeft: '1px solid #475569',
            fontSize: '9.5px',
            lineHeight: 1.55,
            backgroundColor: '#ffffff',
            color: '#0f172a',
          }}
        >
          <colgroup>
            <col style={{ width: '2.6%' }} />
            <col style={{ width: '5.4%' }} />
            <col style={{ width: '6.6%' }} />
            <col style={{ width: '5.8%' }} />
            <col style={{ width: '8.0%' }} />
            <col style={{ width: '5.8%' }} />
            <col style={{ width: '11.5%' }} />
            <col style={{ width: '7.2%' }} />
            <col style={{ width: '6.1%' }} />
            <col style={{ width: '5.6%' }} />
            <col style={{ width: '6.5%' }} />
            <col style={{ width: '6.1%' }} />
            <col style={{ width: '6.1%' }} />
            <col style={{ width: '6.7%' }} />
            <col style={{ width: '5.0%' }} />
            <col style={{ width: '5.0%' }} />
          </colgroup>
          <thead>
            <tr style={{ backgroundColor: '#e2e8f0', color: '#0f172a', textAlign: 'center', fontWeight: 800 }}>
              <th style={headerCellStyle}>ক্রমিক</th>
              <th style={headerCellStyle}>তারিখ</th>
              <th style={headerCellStyle}>গাড়ি</th>
              <th style={headerCellStyle}>ট্রিপ ধরন</th>
              <th style={headerCellStyle}>সময় (আপ/ডাউন)</th>
              <th style={headerCellStyle}>ব্যবধান</th>
              <th style={headerCellStyle}>রুট (রেজাল্ট)</th>
              <th style={headerCellStyle}>কিমি</th>
              <th style={{ ...headerCellStyle, textAlign: 'right' }}>সিট ভাড়া</th>
              <th style={{ ...headerCellStyle, textAlign: 'right' }}>মালের ভাড়া</th>
              <th style={{ ...headerCellStyle, textAlign: 'right' }}>মোট টাকা</th>
              <th style={{ ...headerCellStyle, textAlign: 'right' }}>গাড়ি ভাড়া</th>
              <th style={{ ...headerCellStyle, textAlign: 'right' }}>ট্রিপ খরচ</th>
              <th style={{ ...headerCellStyle, textAlign: 'right' }}>নিট উদ্বৃত্ত</th>
              <th style={headerCellStyle}>সুপারভাইজার</th>
              <th style={headerCellStyle}>ড্রাইভার</th>
            </tr>
          </thead>
          <tbody>
            {pairs.map((p, idx) => {
              const upTime = p.upTrip?.departureTime ? formatTime12Hour(p.upTrip.departureTime) : '-';
              const downTime = p.downTrip?.departureTime ? formatTime12Hour(p.downTrip.departureTime) : '-';
              const timeDiff = calculateTimeDifference(p.upTrip?.departureTime, p.downTrip?.departureTime, p.isNightHoldMatch);
              const combinedRoute = combineRouteNames(p.upRouteName, p.downRouteName);
              const upDist = p.upDistanceKm || 75;
              const downDist = p.downDistanceKm || 75;
              const totalKm = upDist + downDist;
              const pf = getPairFares(p);
              const fin = getPairFinancials(p, pf);

              return (
                <tr
                  key={p.vehicleId}
                  style={{ backgroundColor: idx % 2 === 1 ? '#f1f5f9' : '#ffffff', color: '#0f172a' }}
                >
                  <td style={{ ...cellBorderStyle, textAlign: 'center', fontWeight: 700 }}>
                    {toBengaliDigits(idx + 1)}
                  </td>
                  <td style={{ ...cellBorderStyle, textAlign: 'center', fontWeight: 600 }}>
                    {formatBengaliDate(date)}
                  </td>
                  <td style={{ ...cellBorderStyle, fontWeight: 800, color: '#0f172a' }}>
                    {p.vehicleRegNo}
                  </td>
                  <td style={{ ...cellBorderStyle, textAlign: 'center', fontWeight: 700 }}>
                    <span
                      style={{
                        display: 'inline-block',
                        padding: '3px 6px',
                        lineHeight: 1.4,
                        borderRadius: '4px',
                        backgroundColor: p.isNightHoldMatch ? '#eff6ff' : '#f1f5f9',
                        color: p.isNightHoldMatch ? '#1e3a8a' : '#334155',
                      }}
                    >
                      {p.isNightHoldMatch ? '🌙 নাইট হোল্ড' : 'রেগুলার'}
                    </span>
                  </td>
                  <td style={{ ...cellBorderStyle, fontWeight: 700 }}>
                    <div style={{ color: '#1e3a8a', marginBottom: '2px' }}>আপ: {upTime}</div>
                    <div style={{ color: '#16a34a' }}>ডা: {downTime}</div>
                  </td>
                  <td style={{ ...cellBorderStyle, textAlign: 'center', fontWeight: 700 }}>
                    {timeDiff}
                  </td>
                  <td style={{ ...cellBorderStyle, fontWeight: 700 }}>
                    {combinedRoute}
                  </td>
                  <td style={{ ...cellBorderStyle, textAlign: 'center', fontWeight: 700 }}>
                    {toBengaliDigits(upDist)}+{toBengaliDigits(downDist)}={toBengaliDigits(totalKm)}
                  </td>
                  <td style={{ ...cellBorderStyle, textAlign: 'right', fontWeight: 700, color: '#16a34a', fontVariantNumeric: 'tabular-nums' }}>
                    {formatTaka(pf.totalSeat)}
                  </td>
                  <td style={{ ...cellBorderStyle, textAlign: 'right', fontWeight: 700, color: '#1d4ed8', fontVariantNumeric: 'tabular-nums' }}>
                    {formatTaka(pf.totalCargo)}
                  </td>
                  <td style={{ ...cellBorderStyle, textAlign: 'right', fontWeight: 800, color: '#16a34a', fontVariantNumeric: 'tabular-nums' }}>
                    {formatTaka(pf.combinedTotal)}
                  </td>
                  <td style={{ ...cellBorderStyle, textAlign: 'right', fontWeight: 700, color: '#1d4ed8', fontVariantNumeric: 'tabular-nums' }}>
                    <div>{formatTaka(pf.totalRent)}</div>
                    <div style={{ fontSize: '8px', color: '#475569', fontWeight: 600 }}>
                      {formatTaka(pf.upRent)}+{formatTaka(pf.downRent)}
                    </div>
                  </td>
                  <td style={{ ...cellBorderStyle, textAlign: 'right', fontWeight: 700, color: '#d97706', fontVariantNumeric: 'tabular-nums' }}>
                    <div>{formatTaka(fin.operationalExpense)}</div>
                    {fin.fuelActualCost > 0 && (
                      <div style={{ fontSize: '8px', color: '#475569', fontWeight: 600 }}>
                        তেল: {formatTaka(fin.fuelActualCost)}
                      </div>
                    )}
                  </td>
                  <td
                    style={{
                      ...cellBorderStyle,
                      textAlign: 'right',
                      fontWeight: 800,
                      color: fin.netBalance >= 0 ? '#16a34a' : '#dc2626',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    <div>{formatTaka(fin.netBalance)}</div>
                    <div style={{ fontSize: '8px', color: '#475569', fontWeight: 600 }}>
                      {toBengaliDigits(fin.completeness.percent)}%
                    </div>
                  </td>
                  <td style={{ ...cellBorderStyle, fontWeight: 600 }}>
                    {p.supervisor || '-'}
                  </td>
                  <td style={{ ...cellBorderStyle, fontWeight: 600 }}>
                    {p.driver || p.upTrip?.driver || p.downTrip?.driver || '-'}
                  </td>
                </tr>
              );
            })}

            {pairs.length === 0 && (
              <tr>
                <td
                  colSpan={16}
                  style={{
                    ...cellBorderStyle,
                    padding: '18px',
                    textAlign: 'center',
                    color: '#64748b',
                    fontWeight: 600,
                  }}
                >
                  এই তারিখে প্রদর্শনের জন্য কোনো ট্রিপ সমন্বয় ডাটা পাওয়া যায়নি।
                </td>
              </tr>
            )}
          </tbody>
          {pairs.length > 0 && (
            <tfoot>
              <tr style={{ backgroundColor: '#e2e8f0', fontWeight: 800, color: '#0f172a' }}>
                <td colSpan={8} style={{ ...cellBorderStyle, padding: '8px 6px', textAlign: 'right', backgroundColor: '#e2e8f0' }}>
                  সর্বমোট আদায়, খরচ ও নিট উদ্বৃত্ত:
                </td>
                <td style={{ ...cellBorderStyle, padding: '8px 5px', textAlign: 'right', color: '#16a34a', fontVariantNumeric: 'tabular-nums', backgroundColor: '#e2e8f0' }}>
                  {formatTaka(totalSeatCollection)}
                </td>
                <td style={{ ...cellBorderStyle, padding: '8px 5px', textAlign: 'right', color: '#1d4ed8', fontVariantNumeric: 'tabular-nums', backgroundColor: '#e2e8f0' }}>
                  {formatTaka(totalCargoCollection)}
                </td>
                <td style={{ ...cellBorderStyle, padding: '8px 5px', textAlign: 'right', color: '#16a34a', fontVariantNumeric: 'tabular-nums', backgroundColor: '#e2e8f0' }}>
                  {formatTaka(totalCombinedCollection)}
                </td>
                <td style={{ ...cellBorderStyle, padding: '8px 5px', textAlign: 'right', color: '#1d4ed8', fontVariantNumeric: 'tabular-nums', backgroundColor: '#e2e8f0' }}>
                  {formatTaka(totalAllVehicleRent)}
                </td>
                <td style={{ ...cellBorderStyle, padding: '8px 5px', textAlign: 'right', color: '#d97706', fontVariantNumeric: 'tabular-nums', backgroundColor: '#e2e8f0' }}>
                  {formatTaka(totalOperationalExpense)}
                </td>
                <td style={{ ...cellBorderStyle, padding: '8px 5px', textAlign: 'right', color: totalNetBalance >= 0 ? '#16a34a' : '#dc2626', fontVariantNumeric: 'tabular-nums', backgroundColor: '#e2e8f0' }}>
                  <div>{formatTaka(totalNetBalance)}</div>
                  <div style={{ fontSize: '8px', color: '#334155' }}>ব্যয় {formatTaka(totalGrandExpense)}</div>
                </td>
                <td colSpan={2} style={{ ...cellBorderStyle, padding: '8px 5px', textAlign: 'center', backgroundColor: '#e2e8f0' }}>
                  মোট: {toBengaliDigits(pairs.length)} টি ট্রিপ
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );

  return (
    <div className="space-y-2">
      <div className="space-y-2 print:hidden">
      {/* Compact Excel Header Card */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="bg-[#1d4ed8] px-3 py-2 text-white flex flex-col md:flex-row md:items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Scale className="w-4 h-4 text-[#bfdbfe] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-xs sm:text-sm font-bold leading-tight truncate">
                ট্রিপ হিসাব সমন্বয় শীট (আপ + ডাউন কালেকশন)
              </h2>
              <p className="hidden sm:block text-[10px] text-[#dbeafe] leading-tight truncate">
                প্রতিটি গাড়ির আপ ও ডাউন ট্রিপ ক্যাশ সংগ্রহ ম্যাচিং, অডিট ও ডাউনলোড
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto flex-nowrap pb-0.5 shrink-0">
            <div className="flex items-center gap-1 vms-bevel-btn px-2 py-1 rounded-lg text-[11px] font-bold shrink-0 whitespace-nowrap">
              <Calendar className="w-3.5 h-3.5 text-[#1d63ff] dark:text-[#2b95ff] shrink-0" />
              <DateInput
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="bg-transparent outline-none cursor-pointer text-[11px] vms-neon-label"
              />
            </div>

            <button
              type="button"
              onClick={fetchReconciliationData}
              className="p-1.5 bg-[#1e40af] hover:bg-[#1d4ed8] text-white rounded-lg border border-[#3b82f6]/40 transition-colors cursor-pointer shrink-0"
              title="রিফ্রেশ"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={exportToExcel}
              className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white border border-emerald-500 rounded-lg text-[11px] font-bold shadow-2xs transition-all cursor-pointer whitespace-nowrap shrink-0"
              title="এক্সেল ফাইল (.csv) হিসেবে ডাউনলোড করুন"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadTablePDF}
              className="inline-flex items-center gap-1 px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white border border-rose-500 rounded-lg text-[11px] font-bold shadow-2xs transition-all cursor-pointer whitespace-nowrap shrink-0"
              title="শুধু ডাটা টেবিল পিডিএফ ডাউনলোড করুন"
            >
              <Download className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>

            <button
              type="button"
              onClick={() => setShowWhatsAppModal(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1 bg-teal-600 hover:bg-teal-700 text-white border border-teal-500 rounded-lg text-[11px] font-bold shadow-2xs transition-all cursor-pointer whitespace-nowrap shrink-0"
              title="মালিকদের মোবাইলে হোয়াটসঅ্যাপে হিসাব পাঠান"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>WA মালিক</span>
            </button>

            <button
              type="button"
              onClick={() => setShowPrintModal(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#1d4ed8] hover:bg-[#1e40af] text-white border border-[#1e40af] rounded-lg text-[11px] font-bold shadow-2xs transition-all cursor-pointer whitespace-nowrap shrink-0"
              title="শুধু টেবিল প্রিন্ট / পিডিএফ প্রিভিউ দেখুন"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>প্রিন্ট</span>
            </button>
          </div>
        </div>
      </div>

      {/* Alert Messages */}
      {successMsg && (
        <div className="p-2.5 bg-[#eff6ff] text-[#1e3a8a] rounded-xl text-xs font-semibold border border-[#bfdbfe] flex items-center gap-2">
          <CheckCircle className="w-4 h-4 shrink-0 text-[#1d4ed8]" />
          <span>{successMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="p-2.5 bg-red-50 text-red-700 rounded-xl text-xs font-semibold border border-red-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Excel-Grid Summary Matrix */}
      <div className="bg-slate-200 dark:bg-[#192944] border border-slate-200 dark:border-[#192944] rounded-xl overflow-hidden shadow-2xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-px">
          <div className="bg-white dark:bg-[#0b1424]">
            <div className="bg-[#1e3a8a] px-2.5 py-1 text-[10px] font-bold text-white">
              মোট কম্বাইন্ড আদায় (সিট + মাল)
            </div>
            <div className="px-3 py-1.5">
              <div className="text-sm sm:text-base font-black text-[#16a34a] tabular-nums">
                {formatTaka(totalCombinedCollection)}
              </div>
              <div className="text-[10px] text-slate-600 dark:text-slate-400 font-semibold tabular-nums">
                সিট: {formatTaka(totalSeatCollection)} · মাল: {formatTaka(totalCargoCollection)} · গাড়ি ভাড়া: <strong className="text-[#1d4ed8] dark:text-[#38bdf8]">{formatTaka(totalAllVehicleRent)}</strong>
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-[#0b1424]">
            <div className="bg-[#1e40af] px-2.5 py-1 text-[10px] font-bold text-white">
              মোট ব্যয় ও নিট উদ্বৃত্ত
            </div>
            <div className="px-3 py-1.5">
              <div className={`text-sm sm:text-base font-black tabular-nums ${totalNetBalance >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'}`}>
                {formatTaka(totalNetBalance)}
              </div>
              <div className="text-[10px] text-slate-600 dark:text-slate-400 font-semibold tabular-nums">
                ট্রিপ খরচ: <strong className="text-[#d97706] dark:text-[#ffd000]">{formatTaka(totalOperationalExpense)}</strong> · তেল: {formatTaka(totalAllFuelCost)} · ব্যয়: {formatTaka(totalGrandExpense)}
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-[#0b1424]">
            <div className="bg-[#1d4ed8] px-2.5 py-1 text-[10px] font-bold text-white">
              সমন্বিত গাড়ি সংখ্যা
            </div>
            <div className="px-3 py-1.5">
              <div className="text-sm sm:text-base font-black text-[#1e3a8a] dark:text-white tabular-nums">
                {toBengaliDigits(reconciledCount)} / {toBengaliDigits(pairs.length)}
              </div>
              <div className="text-[10px] text-slate-600 dark:text-slate-400">অনুমোদিত সমন্বয় সম্পন্ন</div>
            </div>
          </div>

          <div className="bg-white dark:bg-[#0b1424]">
            <div className={`${pendingCount === 0 ? 'bg-[#1d4ed8]' : 'bg-[#1e40af]'} px-2.5 py-1 text-[10px] font-bold text-white flex items-center justify-between`}>
              <span>অসমন্বিত / অপেক্ষমান ট্রিপ</span>
              {pendingCount === 0 && (
                <span className="px-1.5 py-0.2 vms-info-chip text-[9px] font-bold">সব সমন্বিত</span>
              )}
            </div>
            <div className="px-3 py-1.5">
              <div className={`text-sm sm:text-base font-black tabular-nums ${pendingCount === 0 ? 'text-[#1d4ed8] dark:text-[#38bdf8]' : 'text-[#1e3a8a] dark:text-white'}`}>
                {toBengaliDigits(pendingCount)} টি
              </div>
              <div className="text-[10px] text-slate-600 dark:text-slate-400">
                {pendingCount === 0 ? 'সকল ট্রিপ সমন্বিত' : 'ডাউন বা আপ ট্রিপ অপেক্ষমান'}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Filter Tabs and Quick Batch Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 bg-white dark:bg-[#0b1424] p-1.5 rounded-xl border border-slate-200 dark:border-[#192944] shadow-2xs">
        <div className="flex items-center gap-1 vms-tab-group p-0.5 rounded-xl text-[11px] font-bold overflow-x-auto flex-nowrap max-w-full">
          <button
            type="button"
            onClick={() => setFilterTab('ALL')}
            className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              filterTab === 'ALL' ? 'vms-tab-selected' : 'vms-tab-idle'
            }`}
          >
            সকল ট্রিপ ({toBengaliDigits(pairs.length)})
          </button>
          <button
            type="button"
            onClick={() => setFilterTab('RECONCILED')}
            className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0 ${
              filterTab === 'RECONCILED' ? 'vms-tab-selected' : 'vms-tab-idle'
            }`}
          >
            <CheckCircle className="w-3.5 h-3.5" />
            <span>সমন্বিত ({toBengaliDigits(reconciledCount)})</span>
          </button>
          <button
            type="button"
            onClick={() => setFilterTab('PENDING')}
            className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0 ${
              filterTab === 'PENDING' ? 'vms-tab-selected' : 'vms-tab-idle'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>অপেক্ষমান ({toBengaliDigits(pendingCount)})</span>
          </button>
        </div>

        {canEditExpenses && readyCount > 0 && (
          <button
            type="button"
            disabled={batchReconciling}
            onClick={handleBatchReconcile}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-xl text-[11px] font-bold shadow-2xs transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="w-4 h-4 text-[#dbeafe]" />
            <span>
              {batchReconciling
                ? 'সমন্বয় হচ্ছে...'
                : `সব প্রস্তুত সমন্বয় অনুমোদন (${toBengaliDigits(readyCount)}টি)`}
            </span>
          </button>
        )}
      </div>

      {/* Pairs Reconciliation Table (Route Drawers) */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="px-3 py-2 bg-[#1e3a8a] text-white flex items-center justify-between gap-2 flex-nowrap overflow-x-auto">
          <h3 className="font-bold text-xs text-white whitespace-nowrap shrink-0">
            রুট ভিত্তিক আপ ও ডাউন সমন্বয় তালিকা ({toBengaliDigits(filteredPairs.length)} টি গাড়ি)
          </h3>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                const next: Record<string, boolean> = {};
                reconRouteGroups.forEach((g) => {
                  next[g.routeLabel] = true;
                });
                setExpandedReconRoutes(next);
              }}
              className="px-2 py-0.5 vms-bevel-btn vms-glow-blue rounded text-[10px] font-bold whitespace-nowrap cursor-pointer"
            >
              সব খুলুন
            </button>
            <button
              type="button"
              onClick={() => {
                const next: Record<string, boolean> = {};
                reconRouteGroups.forEach((g) => {
                  next[g.routeLabel] = false;
                });
                setExpandedReconRoutes(next);
              }}
              className="px-2 py-0.5 vms-bevel-btn rounded text-[10px] font-bold whitespace-nowrap cursor-pointer"
            >
              সব বন্ধ করুন
            </button>
          </div>
        </div>

        {filteredPairs.length === 0 ? (
          <div className="text-center py-10 px-4">
            {filterTab === 'PENDING' ? (
              <div className="max-w-md mx-auto p-5 bg-[#eff6ff] rounded-2xl border border-[#bfdbfe]">
                <CheckCircle className="w-9 h-9 text-[#1d4ed8] mx-auto mb-2" />
                <h4 className="font-bold text-sm text-[#1e3a8a]">কোনো ট্রিপ অপেক্ষমান নেই!</h4>
                <p className="text-xs text-[#1d4ed8] mt-1">
                  আজকের সকল গাড়ির আপ ও ডাউন ট্রিপ সফলভাবে সমন্বয় করা হয়েছে।
                </p>
              </div>
            ) : filterTab === 'RECONCILED' ? (
              <div className="text-xs text-slate-400">এখনো কোনো ট্রিপ সমন্বয় করা হয়নি।</div>
            ) : (
              <div className="text-xs text-slate-400">এই তারিখে কোনো গাড়ির ট্রিপ রেকর্ড নেই।</div>
            )}
          </div>
        ) : (
          <div className="p-2 space-y-1.5">
            {reconRouteGroups.map((group, gIdx) => {
              const isOpen =
                expandedReconRoutes[group.routeLabel] !== undefined
                  ? expandedReconRoutes[group.routeLabel]
                  : gIdx === 0;
              const groupCombined = group.items.reduce(
                (sum, p) => sum + getPairFares(p).combinedTotal,
                0
              );
              const groupNet = group.items.reduce(
                (sum, p) => sum + getPairFinancials(p).netBalance,
                0
              );

              return (
                <div
                  key={group.routeLabel}
                  className="border border-slate-200 rounded-lg overflow-hidden bg-white"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedReconRoutes((prev) => ({
                        ...prev,
                        [group.routeLabel]: !isOpen,
                      }))
                    }
                    className="w-full px-3 py-2 bg-[#eff6ff] hover:bg-[#dbeafe] flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {isOpen ? (
                        <ChevronDown className="w-4 h-4 text-[#1d4ed8] shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-[#1d4ed8] shrink-0" />
                      )}
                      <span className="text-xs font-extrabold text-[#1e3a8a] truncate">
                        {group.routeLabel}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-[10.5px] font-bold shrink-0 whitespace-nowrap tabular-nums">
                      <span className="text-[#1d4ed8]">
                        {toBengaliDigits(group.items.length)} গাড়ি
                      </span>
                      <span className="text-[#16a34a]">আয় {formatTaka(groupCombined)}</span>
                      <span className={groupNet >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'}>
                        নিট {formatTaka(groupNet)}
                      </span>
                    </div>
                  </button>

                  {isOpen && (
                    <div className="overflow-x-auto border-t border-slate-200">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="bg-[#1d4ed8] text-white border-b border-[#1e40af]">
                            <th className="py-1.5 px-2 font-bold border-r border-blue-600/60">গাড়ির নম্বর ও রুট</th>
                            <th className="py-1.5 px-2 font-bold border-r border-blue-600/60">আপ ট্রিপ (Up Collection)</th>
                            <th className="py-1.5 px-2 font-bold border-r border-blue-600/60">ডাউন ট্রিপ (Down Collection)</th>
                            <th className="py-1.5 px-2 font-bold text-right border-r border-blue-600/60 bg-[#1e40af]">সিট ভাড়া</th>
                            <th className="py-1.5 px-2 font-bold text-right border-r border-blue-600/60 bg-[#1e40af]">মালের ভাড়া</th>
                            <th className="py-1.5 px-2 font-bold text-right border-r border-blue-600/60 bg-[#1e3a8a]">মোট টাকা</th>
                            <th className="py-1.5 px-2 font-bold text-right border-r border-blue-600/60 bg-[#1e40af]">গাড়ি ভাড়া (আপ+ডাউন)</th>
                            <th className="py-1.5 px-2 font-bold text-right border-r border-blue-600/60 bg-[#1e40af]">ট্রিপ খরচ ও তেল</th>
                            <th className="py-1.5 px-2 font-bold text-right border-r border-blue-600/60 bg-[#1e3a8a]">নিট উদ্বৃত্ত ও ১০০%</th>
                            <th className="py-1.5 px-2 font-bold text-center border-r border-blue-600/60">স্ট্যাটাস</th>
                            <th className="py-1.5 px-2 font-bold text-center">অ্যাকশন</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {group.items.map((p) => {
                  const isReconciled = p.reconciliationStatus === 'reconciled';
                  const isReady = p.reconciliationStatus === 'ready';
                  const pf = getPairFares(p);
                  const fin = getPairFinancials(p, pf);

                  return (
                    <tr key={p.vehicleId} className="odd:bg-white even:bg-[#f1f5f9] hover:bg-[#eff6ff] transition-colors">
                      <td className="py-1.5 px-2 border-r border-slate-200">
                        <div className="font-bold text-slate-900 flex items-center gap-1.5">
                          <Bus className="w-4 h-4 text-[#1d4ed8]" />
                          <span>{p.vehicleRegNo}</span>
                        </div>
                        <div className="text-[10px] text-slate-500 flex flex-wrap gap-2 mt-0.5">
                          <span>সুপারভাইজার: <strong className="text-slate-700">{p.supervisor}</strong></span>
                          {(p.driver || p.upTrip?.driver || p.downTrip?.driver) && (
                            <span>| ড্রাইভার: <strong className="text-slate-700">{p.driver || p.upTrip?.driver || p.downTrip?.driver}</strong></span>
                          )}
                        </div>
                      </td>

                      {/* Up Trip */}
                      <td className="py-1.5 px-2 border-r border-slate-200">
                        {p.upTrip ? (
                          <div>
                            <div className="font-semibold text-slate-800">
                              {p.upTrip.tripNo} ({formatTime12Hour(p.upTrip.departureTime)})
                            </div>
                            <div className="font-bold text-[#1e3a8a] text-xs tabular-nums">
                              {formatTaka(pf.upTotal)}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              সিট বুকড: {toBengaliDigits(p.upTrip.totalBookedSeats || 0)}
                              {pf.upCargo > 0 && ` | সিট: ${formatTaka(pf.upSeat)} + মাল: ${formatTaka(pf.upCargo)}`}
                            </div>
                            {p.isNightHoldMatch && (
                              <span className="inline-block mt-0.5 px-1.5 py-0.2 bg-[#1e3a8a] text-white text-[9px] rounded font-bold">
                                নাইট হোল্ড আপ
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400 italic">কোনো আপ ট্রিপ নেই</span>
                        )}
                      </td>

                      {/* Down Trip */}
                      <td className="py-1.5 px-2 border-r border-slate-200">
                        {p.downTrip ? (
                          <div>
                            <div className="font-semibold text-slate-800">
                              {p.downTrip.tripNo} ({formatTime12Hour(p.downTrip.departureTime)})
                            </div>
                            <div className="font-bold text-[#1d4ed8] text-xs tabular-nums">
                              {formatTaka(pf.downTotal)}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              সিট বুকড: {toBengaliDigits(p.downTrip.totalBookedSeats || 0)}
                              {pf.downCargo > 0 && ` | সিট: ${formatTaka(pf.downSeat)} + মাল: ${formatTaka(pf.downCargo)}`}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400 italic">কোনো ডাউন ট্রিপ নেই</span>
                        )}
                      </td>

                      {/* Seat Fare */}
                      <td className="py-1.5 px-2 text-right font-bold text-[#16a34a] tabular-nums whitespace-nowrap border-r border-slate-200">
                        {formatTaka(pf.totalSeat)}
                      </td>

                      {/* Cargo Fare */}
                      <td className="py-1.5 px-2 text-right font-bold text-[#1d4ed8] tabular-nums whitespace-nowrap border-r border-slate-200">
                        {formatTaka(pf.totalCargo)}
                      </td>

                      {/* Combined Total */}
                      <td className="py-1.5 px-2 text-right tabular-nums whitespace-nowrap border-r border-slate-200">
                        <div className="text-sm font-black text-[#16a34a]">
                          {formatTaka(pf.combinedTotal)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          ({formatTaka(pf.upTotal)} + {formatTaka(pf.downTotal)})
                        </div>
                      </td>

                      {/* Vehicle Rent UP + DOWN */}
                      <td className="py-1.5 px-2 text-right tabular-nums whitespace-nowrap border-r border-slate-200">
                        <div className="text-sm font-black text-[#1d4ed8]">
                          {formatTaka(pf.totalRent)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          আপ {formatTaka(pf.upRent)} + ডাঃ {formatTaka(pf.downRent)}
                        </div>
                      </td>

                      {/* Operational Trip Expense + Fuel */}
                      <td className="py-1.5 px-2 text-right tabular-nums whitespace-nowrap border-r border-slate-200">
                        {fin.matchedExpense ? (
                          <div className="text-sm font-black text-[#d97706]">
                            {formatTaka(fin.operationalExpense)}
                          </div>
                        ) : (
                          <div className="text-[10px] font-bold text-slate-400">খরচ বাকি</div>
                        )}
                        <div className="text-[10px] text-slate-500">
                          তেল: {formatTaka(fin.fuelActualCost)}
                        </div>
                      </td>

                      {/* Net Balance & 100% Completeness */}
                      <td className="py-1.5 px-2 text-right tabular-nums whitespace-nowrap border-r border-slate-200">
                        <div className={`text-sm font-black ${fin.netBalance >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'}`}>
                          {formatTaka(fin.netBalance)}
                        </div>
                        <div className="mt-0.5 flex items-center justify-end gap-1">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9.5px] font-black border ${
                              fin.completeness.isComplete
                                ? 'bg-[#f0fdf4] text-[#16a34a] border-[#bbf7d0]'
                                : 'bg-[#eff6ff] text-[#1e3a8a] border-[#bfdbfe]'
                            }`}
                          >
                            {toBengaliDigits(fin.completeness.percent)}%
                          </span>
                        </div>
                      </td>

                      {/* Status */}
                      <td className="py-1.5 px-2 text-center border-r border-slate-200">
                        {isReconciled ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#eff6ff] text-[#1d4ed8] text-[11px] font-bold rounded-full border border-[#bfdbfe]">
                            <CheckCircle className="w-3.5 h-3.5 text-[#1d4ed8]" />
                            <span>সমন্বিত (১টি পূর্ণাঙ্গ ট্রিপ)</span>
                          </span>
                        ) : isReady ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#1e3a8a] text-white text-[11px] font-bold rounded-full">
                            <Clock className="w-3 h-3 text-[#93c5fd]" />
                            <span>সমন্বয়ের জন্য প্রস্তুত</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#f8fafc] text-[#1e3a8a] text-[11px] font-bold rounded-full border border-slate-200">
                            <AlertCircle className="w-3 h-3 text-[#1d4ed8]" />
                            <span>অসম্পূর্ণ ট্রিপ (অপেক্ষমান)</span>
                          </span>
                        )}
                      </td>

                      {/* Action */}
                      <td className="py-1.5 px-2 text-right">
                        <div className="flex flex-col items-end gap-1.5">
                          {isReconciled ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#f8fafc] text-[#1e3a8a] text-[10px] font-bold rounded-lg border border-slate-200">
                              <ShieldCheck className="w-3.5 h-3.5 text-[#1d4ed8]" />
                              <span>অনুমোদিত: {p.existingReconciliation?.reconciledBy || 'এডমিন'}</span>
                            </span>
                          ) : canEditExpenses ? (
                            <button
                              type="button"
                              disabled={reconcilingVehicleId === p.vehicleId}
                              onClick={() => handleReconcile(p)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-xl text-xs font-bold shadow-xs hover:shadow-md transition-all cursor-pointer disabled:opacity-50"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>
                                {reconcilingVehicleId === p.vehicleId ? 'সমন্বয় হচ্ছে...' : 'হিসাব অনুমোদন করুন'}
                              </span>
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#f8fafc] text-slate-600 text-[10px] font-bold rounded-lg border border-slate-200">
                              <Clock className="w-3 h-3 text-[#1d4ed8]" />
                              <span>অপেক্ষমান (ভিউ-ওনলি)</span>
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={() => setSelectedTripTarget(buildCompleteTarget(p))}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#eff6ff] hover:bg-[#dbeafe] text-[#1d4ed8] border border-[#bfdbfe] rounded-lg text-[10.5px] font-bold transition-colors cursor-pointer"
                          >
                            {fin.matchedExpense ? <Eye className="w-3 h-3" /> : <Receipt className="w-3 h-3" />}
                            <span>খরচ / ১০০% ভিউ</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                        })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}

            <div className="px-3 py-2 bg-[#eff6ff] border border-[#bfdbfe] rounded-lg flex flex-wrap items-center justify-between gap-2 text-[11px] font-extrabold text-[#1e3a8a] tabular-nums">
              <span>সর্বমোট ({toBengaliDigits(filteredPairs.length)} টি গাড়ি):</span>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-[#16a34a]">
                  সিট {formatTaka(filteredPairs.reduce((sum, p) => sum + getPairFares(p).totalSeat, 0))}
                </span>
                <span className="text-[#1d4ed8]">
                  মাল {formatTaka(filteredPairs.reduce((sum, p) => sum + getPairFares(p).totalCargo, 0))}
                </span>
                <span className="text-[#16a34a]">
                  মোট {formatTaka(filteredPairs.reduce((sum, p) => sum + getPairFares(p).combinedTotal, 0))}
                </span>
                <span className="text-[#1d4ed8]">
                  ভাড়া {formatTaka(filteredPairs.reduce((sum, p) => sum + getPairFares(p).totalRent, 0))}
                </span>
                <span className="text-[#d97706]">
                  খরচ {formatTaka(filteredPairs.reduce((sum, p) => sum + getPairFinancials(p).operationalExpense, 0))}
                </span>
                {(() => {
                  const netSum = filteredPairs.reduce((sum, p) => sum + getPairFinancials(p).netBalance, 0);
                  return (
                    <span className={netSum >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'}>
                      নিট {formatTaka(netSum)}
                    </span>
                  );
                })()}
              </div>
            </div>
          </div>
        )}
      </div>
      </div>

      {/* Off-screen printable table anchor when modal is closed so direct PDF/Print exports ONLY the table */}
      {!showPrintModal && (
        <div className="hidden print:block">
          {renderPrintableTableNode()}
        </div>
      )}

      {/* PDF / Printable Daily Financial Reconciliation Report Modal */}
      {showPrintModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-6xl rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92dvh] sm:max-h-[90dvh]">
            {/* Sticky Modal Header */}
            <div className="shrink-0 px-4 py-3 bg-[#1d4ed8] text-white flex items-center justify-between gap-2 print:hidden">
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="w-5 h-5 text-[#bfdbfe] shrink-0" />
                <div className="min-w-0">
                  <h3 className="font-bold text-sm sm:text-base truncate">
                    দৈনিক ট্রিপ সমন্বয় ডাটা টেবিল — প্রিভিউ
                  </h3>
                  <div className="text-[11px] text-[#dbeafe] truncate">
                    {user?.company?.name || 'কাউন্টার টিকেটিং'} • তারিখ: {formatBengaliDate(date)}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowPrintModal(false)}
                className="p-2 text-[#dbeafe] hover:text-white rounded-xl hover:bg-white/15 transition-colors cursor-pointer shrink-0"
                title="বন্ধ করুন"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Preview Body */}
            <div className="flex-1 overflow-y-auto overscroll-contain">
              {renderPrintableTableNode()}
            </div>

            {/* Sticky Footer */}
            <div className="shrink-0 px-4 py-3 bg-[#f8fafc] border-t border-slate-200 flex flex-wrap items-center justify-end gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] print:hidden">
              <button
                type="button"
                onClick={() => setShowPrintModal(false)}
                className="min-h-[44px] px-4 py-2 bg-white border border-slate-200 text-[#1e3a8a] hover:bg-[#eff6ff] text-xs font-bold rounded-xl cursor-pointer"
              >
                বন্ধ করুন
              </button>

              <button
                type="button"
                onClick={exportToExcel}
                className="min-h-[44px] px-3.5 py-2 bg-[#1e3a8a] hover:bg-[#1e40af] text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4 text-[#93c5fd]" />
                <span>এক্সেল</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadTablePDF}
                className="min-h-[44px] px-3.5 py-2 bg-[#1e40af] hover:bg-[#1e3a8a] text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4 text-[#bfdbfe]" />
                <span>টেবিল PDF</span>
              </button>

              <button
                type="button"
                onClick={handlePrintTableOnly}
                className="min-h-[44px] px-4 py-2 bg-[#1d4ed8] hover:bg-[#1e40af] text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
              >
                <Printer className="w-4 h-4" />
                <span>প্রিন্ট (Landscape)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <CompleteTripModal
        isOpen={Boolean(selectedTripTarget)}
        onClose={() => setSelectedTripTarget(null)}
        target={selectedTripTarget}
        companyName={user?.company?.name || 'কাউন্টার টিকেটিং'}
        canEditExpenses={canEditExpenses}
        onSaved={fetchReconciliationData}
      />

      <OwnerWhatsAppModal
        isOpen={showWhatsAppModal}
        onClose={() => setShowWhatsAppModal(false)}
        companyName={user?.company?.name || 'কাউন্টার টিকেটিং'}
        reportTitle="দৈনিক ট্রিপ হিসাব সমন্বয়"
        dateLabel={formatBengaliDate(date)}
        items={whatsappOwnerItems}
        printableElementId="printable-reconciliation-report"
        printableOrientation="landscape"
      />
    </div>
  );
};
