import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
import { api } from '../services/api.ts';
import type {
  Vehicle,
  Supervisor,
  Counter,
  FuelEntry,
  TripExpenseRecord,
  TripExpenseCategoryConfig,
  TripExpenseSplitValues,
  TripCustomExpenseItem,
  WaybillOfficePresetItem,
  WaybillCustomEntry,
  WaybillSide,
  CompleteTripCounterBreakdown,
} from '../types/index.ts';
import {
  formatTaka,
  toBengaliDigits,
  getTodayDhakaDate,
  formatBengaliDate,
  formatTime12Hour,
} from '../utils/formatters.ts';
import {
  DEFAULT_TRIP_EXPENSE_CATEGORIES,
  DEFAULT_WAYBILL_OFFICE_PRESETS,
  normalizeTripExpenseCategories,
  normalizeWaybillOfficePresets,
  hasSplitExpenseData,
  computeTripExpenseUpTotal,
  computeTripExpenseDownTotal,
  computeTripExpenseTotal,
  computeWaybillSettlement,
  findMatchingTripExpense,
} from '../utils/tripCompleteness.ts';
import {
  compareVehicleRegNo,
  sortVehiclesAscending,
  sortSupervisorsBengali,
} from '../utils/sortUtils.ts';
import { normalizeRegNo } from '../utils/whatsapp.ts';
import { combineRouteNames, downloadElementAsPDF, printElementById } from '../utils/pdfGenerator.ts';
import { resolveCompanyPrintLogoUrl } from '../utils/brandAssets.ts';
import { DateInput } from '../components/DateInput.tsx';
import { ExpenseCategoryManagerModal } from '../components/ExpenseCategoryManagerModal.tsx';
import { WaybillPresetManagerModal } from '../components/WaybillPresetManagerModal.tsx';
import { useDataSync } from '../hooks/useDataSync.ts';
import { extractRouteNumber } from '../utils/routeSort.ts';
import {
  FileSpreadsheet,
  Calendar,
  RefreshCw,
  SlidersHorizontal,
  ArrowUpCircle,
  ArrowDownCircle,
  Bus,
  Plus,
  Trash2,
  Save,
  Lock,
  Unlock,
  CheckCircle2,
  AlertCircle,
  Printer,
  Download,
  Fuel,
  Banknote,
  Scale,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';

interface WaybillReportPageProps {
  initialDate?: string;
  initialVehicleRegNo?: string;
  onOpenExpenseFactory?: () => void;
}

interface EditableCustomRow {
  id: string;
  title: string;
  amount: string;
  isLocked: boolean;
}

interface EditableWaybillRow {
  id: string;
  side: WaybillSide;
  title: string;
  amount: string;
  isLocked: boolean;
  presetId?: string;
}

interface UnifiedWaybillRow {
  key: string;
  vehicleId?: string;
  vehicleRegNo: string;
  upTrip?: any;
  downTrip?: any;
  routeLabel: string;
  supervisor: string;
  driver?: string;
  reconciliationId?: string;
  upCounterBreakdown: CompleteTripCounterBreakdown[];
  downCounterBreakdown: CompleteTripCounterBreakdown[];
  upSeatCollection: number;
  upCargoCollection: number;
  upCollection: number;
  downSeatCollection: number;
  downCargoCollection: number;
  downCollection: number;
  upVehicleRent: number;
  downVehicleRent: number;
  vehicleRentTotal: number;
  fuelPaidExpense: number;
  expense?: TripExpenseRecord;
  upTotal: number;
  downTotal: number;
  settlement: ReturnType<typeof computeWaybillSettlement>;
}

interface DepositTableLine {
  key: string;
  label: string;
  seatsCount: number;
  amount: number;
  isCargo?: boolean;
}

interface DepositTableSummary {
  lines: DepositTableLine[];
  totalSeats: number;
  totalAmount: number;
}

function parseMoneyInput(raw: string): number {
  const ascii = String(raw || '')
    .replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
    .replace(/[^0-9.]/g, '');
  const n = Number(ascii);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
}

export const WaybillReportPage: React.FC<WaybillReportPageProps> = ({
  initialDate,
  initialVehicleRegNo,
  onOpenExpenseFactory,
}) => {
  const { user, isSystemDeveloper, isMasterAdmin, isModerator, isCompanyAdmin, isManager1Only, isSupervisor } =
    useAuth();
  const canEdit = Boolean(!isSystemDeveloper && (isMasterAdmin || isModerator || isCompanyAdmin || isSupervisor));
  const canManageCategories = Boolean(!isSystemDeveloper && (isMasterAdmin || isModerator || isCompanyAdmin));
  const isMasterAdminLockControl = Boolean(!isSystemDeveloper && isManager1Only);

  const [date, setDate] = useState<string>(initialDate || getTodayDhakaDate());
  const [loading, setLoading] = useState<boolean>(true);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [supervisors, setSupervisors] = useState<Supervisor[]>([]);
  const [counters, setCounters] = useState<Counter[]>([]);
  const [pairs, setPairs] = useState<any[]>([]);
  const [fuelEntries, setFuelEntries] = useState<FuelEntry[]>([]);
  const [tripExpenses, setTripExpenses] = useState<TripExpenseRecord[]>([]);
  const [categories, setCategories] = useState<TripExpenseCategoryConfig[]>(
    DEFAULT_TRIP_EXPENSE_CATEGORIES
  );
  const [presets, setPresets] = useState<WaybillOfficePresetItem[]>(DEFAULT_WAYBILL_OFFICE_PRESETS);

  // Selected trip & editable state
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>('');
  const [selectedVehicleRegNo, setSelectedVehicleRegNo] = useState<string>(initialVehicleRegNo || '');
  const [selectedSupervisor, setSelectedSupervisor] = useState<string>('');
  const [editingExpenseId, setEditingExpenseId] = useState<string | undefined>(undefined);
  const [linkedUpTripId, setLinkedUpTripId] = useState<string | undefined>(undefined);
  const [linkedDownTripId, setLinkedDownTripId] = useState<string | undefined>(undefined);
  const [linkedReconciliationId, setLinkedReconciliationId] = useState<string | undefined>(undefined);

  // Part 1 & 2 state
  const [upValues, setUpValues] = useState<Record<string, string>>({});
  const [downValues, setDownValues] = useState<Record<string, string>>({});
  const [lockedUpKeys, setLockedUpKeys] = useState<string[]>([]);
  const [lockedDownKeys, setLockedDownKeys] = useState<string[]>([]);
  const [upCustomRows, setUpCustomRows] = useState<EditableCustomRow[]>([]);
  const [downCustomRows, setDownCustomRows] = useState<EditableCustomRow[]>([]);

  // Part 3 state (Left = Credit / জমা, Right = Debit / খরচ ও দেনা)
  const [officeCreditRows, setOfficeCreditRows] = useState<EditableWaybillRow[]>([]);
  const [officeDebitRows, setOfficeDebitRows] = useState<EditableWaybillRow[]>([]);
  const [notes, setNotes] = useState<string>('');

  const [saving, setSaving] = useState<boolean>(false);
  const [successMsg, setSuccessMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [showCatManager, setShowCatManager] = useState<boolean>(false);
  const [showPresetManager, setShowPresetManager] = useState<boolean>(false);
  const [pendingSelectRegNo, setPendingSelectRegNo] = useState<string>(initialVehicleRegNo || '');
  const [expandedWaybillRoutes, setExpandedWaybillRoutes] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (initialDate) {
      setDate(initialDate);
      setSelectedVehicleId('');
      setSelectedVehicleRegNo('');
      setEditingExpenseId(undefined);
    }
    if (initialVehicleRegNo) setPendingSelectRegNo(initialVehicleRegNo);
  }, [initialDate, initialVehicleRegNo]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [vRes, sRes, cntRes, reconRes, fuelRes, expRes, catRes, presetRes] = await Promise.all([
        api.getVehicles().catch(() => ({ vehicles: [] as Vehicle[] })),
        api.getSupervisors().catch(() => ({ supervisors: [] as Supervisor[] })),
        api.getCounters().catch(() => ({ counters: [] as Counter[] })),
        api.getReconciliationCandidates(date).catch(() => ({ pairs: [] as any[] })),
        api.getFuelEntries({ date }).catch(() => ({ entries: [] as FuelEntry[] })),
        api.getTripExpenses({ date }).catch(() => ({ expenses: [] as TripExpenseRecord[] })),
        api.getTripExpenseCategories().catch(() => ({ categories: DEFAULT_TRIP_EXPENSE_CATEGORIES })),
        api.getWaybillPresets().catch(() => ({ presets: DEFAULT_WAYBILL_OFFICE_PRESETS })),
      ]);

      setVehicles(sortVehiclesAscending(vRes.vehicles || []));
      setSupervisors(
        sortSupervisorsBengali((sRes.supervisors || []).filter((s) => s.status !== 'inactive'))
      );
      setCounters((cntRes.counters || []).filter((c) => c.status !== 'inactive'));
      setPairs(reconRes.pairs || []);
      setFuelEntries(fuelRes.entries || []);
      setTripExpenses(expRes.expenses || []);
      setCategories(normalizeTripExpenseCategories(catRes.categories));
      setPresets(normalizeWaybillOfficePresets(presetRes.presets));
    } catch (err: any) {
      setErrorMsg(err.message || 'ওয়েবিল রিপোর্টের তথ্য লোড করা যায়নি।');
    } finally {
      setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useDataSync(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  const sortedVehicles = useMemo(() => sortVehiclesAscending(vehicles), [vehicles]);
  const sortedSupervisors = useMemo(() => sortSupervisorsBengali(supervisors), [supervisors]);
  const activeCategories = useMemo(
    () => normalizeTripExpenseCategories(categories).filter((c) => c.enabled),
    [categories]
  );
  const enabledPresets = useMemo(
    () => normalizeWaybillOfficePresets(presets).filter((p) => p.enabled),
    [presets]
  );

  const computeFuelPaidForVehicle = useCallback(
    (vehicleId?: string, vehicleRegNo?: string, reconciliationId?: string): number => {
      const normReg = normalizeRegNo(vehicleRegNo || '');
      const matching = fuelEntries.filter((f) => {
        if (reconciliationId && f.reconciliationId && f.reconciliationId === reconciliationId) {
          return true;
        }
        if (f.date !== date) return false;
        if (vehicleId && f.vehicleId && f.vehicleId === vehicleId) return true;
        if (normReg && normalizeRegNo(f.vehicleRegNo) === normReg) return true;
        return false;
      });
      const sum = matching.reduce((acc, f) => acc + Math.max(0, Number(f.totalCost) || 0), 0);
      return Math.round(sum * 100) / 100;
    },
    [fuelEntries, date]
  );

  // Build unified daily rows
  const unifiedRows: UnifiedWaybillRow[] = useMemo(() => {
    const rows: UnifiedWaybillRow[] = [];
    const consumedExpenseIds = new Set<string>();

    for (const p of pairs) {
      const matched = findMatchingTripExpense(tripExpenses, {
        operationalDate: date,
        vehicleId: p.vehicleId,
        vehicleRegNo: p.vehicleRegNo,
        upTripId: p.upTrip?.id,
        downTripId: p.downTrip?.id,
        reconciliationId: p.existingReconciliation?.id,
      });
      if (matched) consumedExpenseIds.add(matched.id);

      const upTotal = matched
        ? hasSplitExpenseData(matched)
          ? computeTripExpenseUpTotal(matched)
          : computeTripExpenseTotal(matched)
        : 0;
      const downTotal =
        matched && hasSplitExpenseData(matched) ? computeTripExpenseDownTotal(matched) : 0;

      const upCollection = Number(p.upCollection) || 0;
      const downCollection = Number(p.downCollection) || 0;
      const upCargoCollection = Number(p.upCargoCollection) || 0;
      const downCargoCollection = Number(p.downCargoCollection) || 0;
      const upSeatCollection =
        p.upSeatCollection !== undefined
          ? Number(p.upSeatCollection) || 0
          : Math.max(0, upCollection - upCargoCollection);
      const downSeatCollection =
        p.downSeatCollection !== undefined
          ? Number(p.downSeatCollection) || 0
          : Math.max(0, downCollection - downCargoCollection);
      const upVehicleRent = Number(p.upVehicleRent) || 0;
      const downVehicleRent = Number(p.downVehicleRent) || 0;
      const vehicleRentTotal =
        p.totalVehicleRent !== undefined
          ? Number(p.totalVehicleRent) || 0
          : upVehicleRent + downVehicleRent;
      const fuelPaidExpense = computeFuelPaidForVehicle(
        p.vehicleId,
        p.vehicleRegNo,
        p.existingReconciliation?.id
      );

      const settlement = computeWaybillSettlement({
        upCollection,
        upTripExpense: upTotal,
        fuelPaidExpense,
        downCollection,
        downTripExpense: downTotal,
        vehicleRentTotal,
        officeCreditItems: matched?.officeCreditItems,
        officeDebitItems: matched?.officeDebitItems,
      });

      rows.push({
        key: `${p.vehicleId || p.vehicleRegNo}-${p.upTrip?.id || ''}-${p.downTrip?.id || ''}`,
        vehicleId: p.vehicleId,
        vehicleRegNo: p.vehicleRegNo,
        upTrip: p.upTrip,
        downTrip: p.downTrip,
        routeLabel: combineRouteNames(p.upRouteName, p.downRouteName),
        supervisor:
          matched?.supervisor || p.supervisor || p.upTrip?.supervisor || p.downTrip?.supervisor || '',
        driver: p.driver || p.upTrip?.driver || p.downTrip?.driver || '',
        reconciliationId: p.existingReconciliation?.id,
        upCounterBreakdown: Array.isArray(p.upCounterBreakdown) ? p.upCounterBreakdown : [],
        downCounterBreakdown: Array.isArray(p.downCounterBreakdown) ? p.downCounterBreakdown : [],
        upSeatCollection,
        upCargoCollection,
        upCollection,
        downSeatCollection,
        downCargoCollection,
        downCollection,
        upVehicleRent,
        downVehicleRent,
        vehicleRentTotal,
        fuelPaidExpense,
        expense: matched,
        upTotal,
        downTotal,
        settlement,
      });
    }

    for (const exp of tripExpenses) {
      if (consumedExpenseIds.has(exp.id)) continue;
      const upTotal = hasSplitExpenseData(exp)
        ? computeTripExpenseUpTotal(exp)
        : computeTripExpenseTotal(exp);
      const downTotal = hasSplitExpenseData(exp) ? computeTripExpenseDownTotal(exp) : 0;
      const fuelPaidExpense = computeFuelPaidForVehicle(
        exp.vehicleId,
        exp.vehicleRegNo,
        exp.reconciliationId
      );
      const settlement = computeWaybillSettlement({
        upCollection: exp.waybillSummary?.upCollection || 0,
        upTripExpense: upTotal,
        fuelPaidExpense,
        downCollection: exp.waybillSummary?.downCollection || 0,
        downTripExpense: downTotal,
        vehicleRentTotal: exp.waybillSummary?.vehicleRentTotal || 0,
        officeCreditItems: exp.officeCreditItems,
        officeDebitItems: exp.officeDebitItems,
      });

      rows.push({
        key: `exp-${exp.id}`,
        vehicleId: exp.vehicleId,
        vehicleRegNo: exp.vehicleRegNo,
        routeLabel: 'সরাসরি ওয়েবিল এন্ট্রি',
        supervisor: exp.supervisor || '',
        reconciliationId: exp.reconciliationId,
        upCounterBreakdown: [],
        downCounterBreakdown: [],
        upSeatCollection: exp.waybillSummary?.upCollection || 0,
        upCargoCollection: 0,
        upCollection: exp.waybillSummary?.upCollection || 0,
        downSeatCollection: exp.waybillSummary?.downCollection || 0,
        downCargoCollection: 0,
        downCollection: exp.waybillSummary?.downCollection || 0,
        upVehicleRent: 0,
        downVehicleRent: 0,
        vehicleRentTotal: exp.waybillSummary?.vehicleRentTotal || 0,
        fuelPaidExpense,
        expense: exp,
        upTotal,
        downTotal,
        settlement,
      });
    }

    return rows.sort((a, b) => compareVehicleRegNo(a.vehicleRegNo, b.vehicleRegNo));
  }, [pairs, tripExpenses, date, computeFuelPaidForVehicle]);

  const waybillRouteGroups = useMemo(() => {
    const groups = new Map<string, UnifiedWaybillRow[]>();
    for (const row of unifiedRows) {
      const label = row.routeLabel?.trim() || 'রুট নির্ধারিত নয়';
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label)!.push(row);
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
  }, [unifiedRows]);

  const populateFormFromTarget = useCallback(
    (
      exp?: TripExpenseRecord | null,
      defaults?: {
        vehicleId?: string;
        vehicleRegNo?: string;
        supervisor?: string;
        upTripId?: string;
        downTripId?: string;
        reconciliationId?: string;
      }
    ) => {
      setEditingExpenseId(exp?.id);
      setSelectedVehicleId(exp?.vehicleId || defaults?.vehicleId || '');
      setSelectedVehicleRegNo(exp?.vehicleRegNo || defaults?.vehicleRegNo || '');
      setSelectedSupervisor(exp?.supervisor || defaults?.supervisor || '');
      setLinkedUpTripId(exp?.upTripId || defaults?.upTripId);
      setLinkedDownTripId(exp?.downTripId || defaults?.downTripId);
      setLinkedReconciliationId(exp?.reconciliationId || defaults?.reconciliationId);

      if (!exp) {
        const initUp: Record<string, string> = {};
        const initDown: Record<string, string> = {};
        const initLockedUp: string[] = [];
        const initLockedDown: string[] = [];

        for (const cat of activeCategories) {
          const upAmt = Math.max(0, Number(cat.defaultUpAmount) || 0);
          const downAmt = Math.max(0, Number(cat.defaultDownAmount) || 0);
          if (upAmt > 0 || cat.isUpLocked) {
            initUp[cat.id] = upAmt > 0 ? String(upAmt) : '0';
          }
          if (downAmt > 0 || cat.isDownLocked) {
            initDown[cat.id] = downAmt > 0 ? String(downAmt) : '0';
          }
          if (cat.isUpLocked) initLockedUp.push(cat.id);
          if (cat.isDownLocked) initLockedDown.push(cat.id);
        }

        setUpValues(initUp);
        setDownValues(initDown);
        setLockedUpKeys(initLockedUp);
        setLockedDownKeys(initLockedDown);
        setUpCustomRows([]);
        setDownCustomRows([]);
        setNotes('');
        // Pre-populate Part 3 with enabled company office/counter presets
        setOfficeCreditRows(
          enabledPresets
            .filter((p) => p.side === 'credit')
            .map((p) => ({
              id: `wbcred-${p.id}`,
              side: 'credit',
              title: p.title,
              amount: p.defaultAmount > 0 ? String(p.defaultAmount) : '',
              isLocked: p.isLocked,
              presetId: p.id,
            }))
        );
        setOfficeDebitRows(
          enabledPresets
            .filter((p) => p.side === 'debit')
            .map((p) => ({
              id: `wbdeb-${p.id}`,
              side: 'debit',
              title: p.title,
              amount: p.defaultAmount > 0 ? String(p.defaultAmount) : '',
              isLocked: p.isLocked,
              presetId: p.id,
            }))
        );
        return;
      }

      if (hasSplitExpenseData(exp)) {
        const nextUp: Record<string, string> = {};
        for (const [k, v] of Object.entries(exp.upExpenses || {})) {
          if (Number(v) > 0) nextUp[k] = String(v);
        }
        const nextDown: Record<string, string> = {};
        for (const [k, v] of Object.entries(exp.downExpenses || {})) {
          if (Number(v) > 0) nextDown[k] = String(v);
        }
        setUpValues(nextUp);
        setDownValues(nextDown);
        setUpCustomRows(
          Array.isArray(exp.upCustomExpenses)
            ? exp.upCustomExpenses.map((c) => ({
                id: c.id,
                title: c.title,
                amount: c.amount ? String(c.amount) : '',
                isLocked: Boolean(c.isLocked),
              }))
            : []
        );
        setDownCustomRows(
          Array.isArray(exp.downCustomExpenses)
            ? exp.downCustomExpenses.map((c) => ({
                id: c.id,
                title: c.title,
                amount: c.amount ? String(c.amount) : '',
                isLocked: Boolean(c.isLocked),
              }))
            : []
        );
      } else {
        const nextUp: Record<string, string> = {};
        if (exp.tollExpense) nextUp['tollExpense'] = String(exp.tollExpense);
        if (exp.driverAllowance) nextUp['driverAllowance'] = String(exp.driverAllowance);
        if (exp.supervisorAllowance) nextUp['supervisorAllowance'] = String(exp.supervisorAllowance);
        if (exp.helperAllowance) nextUp['helperAllowance'] = String(exp.helperAllowance);
        if (exp.maintenanceExpense) nextUp['maintenanceExpense'] = String(exp.maintenanceExpense);
        setUpValues(nextUp);
        setDownValues({});
        setUpCustomRows(
          Array.isArray(exp.customExpenses)
            ? exp.customExpenses.map((c) => ({
                id: c.id,
                title: c.title,
                amount: c.amount ? String(c.amount) : '',
                isLocked: Boolean(c.isLocked),
              }))
            : []
        );
        setDownCustomRows([]);
      }

      setLockedUpKeys(Array.isArray(exp.lockedUpKeys) ? exp.lockedUpKeys : []);
      setLockedDownKeys(Array.isArray(exp.lockedDownKeys) ? exp.lockedDownKeys : []);
      setNotes(exp.notes || '');

      // Part 3 rows: use saved entries if present, else pre-populate presets
      const hasSavedPart3 =
        exp.officeCreditItems !== undefined || exp.officeDebitItems !== undefined;
      if (hasSavedPart3) {
        setOfficeCreditRows(
          Array.isArray(exp.officeCreditItems)
            ? exp.officeCreditItems.map((item) => ({
                id: item.id,
                side: 'credit',
                title: item.title,
                amount: item.amount ? String(item.amount) : '',
                isLocked: Boolean(item.isLocked),
                presetId: item.presetId,
              }))
            : []
        );
        setOfficeDebitRows(
          Array.isArray(exp.officeDebitItems)
            ? exp.officeDebitItems.map((item) => ({
                id: item.id,
                side: 'debit',
                title: item.title,
                amount: item.amount ? String(item.amount) : '',
                isLocked: Boolean(item.isLocked),
                presetId: item.presetId,
              }))
            : []
        );
      } else {
        setOfficeCreditRows(
          enabledPresets
            .filter((p) => p.side === 'credit')
            .map((p) => ({
              id: `wbcred-${p.id}`,
              side: 'credit',
              title: p.title,
              amount: p.defaultAmount > 0 ? String(p.defaultAmount) : '',
              isLocked: p.isLocked,
              presetId: p.id,
            }))
        );
        setOfficeDebitRows(
          enabledPresets
            .filter((p) => p.side === 'debit')
            .map((p) => ({
              id: `wbdeb-${p.id}`,
              side: 'debit',
              title: p.title,
              amount: p.defaultAmount > 0 ? String(p.defaultAmount) : '',
              isLocked: p.isLocked,
              presetId: p.id,
            }))
        );
      }
    },
    [enabledPresets, activeCategories]
  );

  // Auto-select initial vehicle or first vehicle on date once loaded
  useEffect(() => {
    if (loading) return;

    if (pendingSelectRegNo) {
      const normPending = normalizeRegNo(pendingSelectRegNo);
      const foundRow = unifiedRows.find((r) => normalizeRegNo(r.vehicleRegNo) === normPending);
      if (foundRow) {
        populateFormFromTarget(foundRow.expense || null, {
          vehicleId: foundRow.vehicleId,
          vehicleRegNo: foundRow.vehicleRegNo,
          supervisor: foundRow.supervisor,
          upTripId: foundRow.upTrip?.id,
          downTripId: foundRow.downTrip?.id,
          reconciliationId: foundRow.reconciliationId,
        });
        setPendingSelectRegNo('');
        return;
      }
      const foundVeh = sortedVehicles.find((v) => normalizeRegNo(v.regNo) === normPending);
      if (foundVeh) {
        populateFormFromTarget(null, {
          vehicleId: foundVeh.id,
          vehicleRegNo: foundVeh.regNo,
        });
        setPendingSelectRegNo('');
        return;
      }
    }

    if (selectedVehicleRegNo) {
      // Keep selection in sync with freshly loaded data
      const normSel = normalizeRegNo(selectedVehicleRegNo);
      const currentRow = unifiedRows.find(
        (r) =>
          (selectedVehicleId && r.vehicleId === selectedVehicleId) ||
          normalizeRegNo(r.vehicleRegNo) === normSel
      );
      if (currentRow && currentRow.expense?.id !== editingExpenseId && !editingExpenseId) {
        populateFormFromTarget(currentRow.expense || null, {
          vehicleId: currentRow.vehicleId,
          vehicleRegNo: currentRow.vehicleRegNo,
          supervisor: currentRow.supervisor,
          upTripId: currentRow.upTrip?.id,
          downTripId: currentRow.downTrip?.id,
          reconciliationId: currentRow.reconciliationId,
        });
      }
      return;
    }

    if (unifiedRows.length > 0) {
      const first = unifiedRows[0];
      populateFormFromTarget(first.expense || null, {
        vehicleId: first.vehicleId,
        vehicleRegNo: first.vehicleRegNo,
        supervisor: first.supervisor,
        upTripId: first.upTrip?.id,
        downTripId: first.downTrip?.id,
        reconciliationId: first.reconciliationId,
      });
    }
  }, [
    loading,
    unifiedRows,
    sortedVehicles,
    pendingSelectRegNo,
    selectedVehicleRegNo,
    selectedVehicleId,
    editingExpenseId,
    populateFormFromTarget,
  ]);

  const activeRow = useMemo(() => {
    if (!selectedVehicleRegNo) return undefined;
    const normSel = normalizeRegNo(selectedVehicleRegNo);
    return unifiedRows.find(
      (r) =>
        (selectedVehicleId && r.vehicleId === selectedVehicleId) ||
        (normSel && normalizeRegNo(r.vehicleRegNo) === normSel)
    );
  }, [unifiedRows, selectedVehicleId, selectedVehicleRegNo]);

  const handleSelectRow = (row: UnifiedWaybillRow) => {
    setSuccessMsg('');
    setErrorMsg('');
    populateFormFromTarget(row.expense || null, {
      vehicleId: row.vehicleId,
      vehicleRegNo: row.vehicleRegNo,
      supervisor: row.supervisor,
      upTripId: row.upTrip?.id,
      downTripId: row.downTrip?.id,
      reconciliationId: row.reconciliationId,
    });
  };

  const handleVehicleDropdownChange = (vehicleId: string) => {
    setSuccessMsg('');
    setErrorMsg('');
    if (!vehicleId) {
      populateFormFromTarget(null);
      return;
    }
    const vObj = sortedVehicles.find((v) => v.id === vehicleId);
    const vReg = vObj?.regNo || '';
    const normVReg = normalizeRegNo(vReg);
    const matchedRow = unifiedRows.find(
      (r) =>
        (r.vehicleId && r.vehicleId === vehicleId) ||
        (normVReg && normalizeRegNo(r.vehicleRegNo) === normVReg)
    );
    if (matchedRow) {
      handleSelectRow(matchedRow);
    } else {
      populateFormFromTarget(null, { vehicleId, vehicleRegNo: vReg });
    }
  };

  // Live financial values for Part 1, Part 2, and Part 3
  const liveUpSplitMap: TripExpenseSplitValues = useMemo(() => {
    const out: TripExpenseSplitValues = {};
    for (const [k, raw] of Object.entries(upValues)) {
      const amt = parseMoneyInput(raw);
      if (amt > 0) out[k] = amt;
    }
    return out;
  }, [upValues]);

  const liveDownSplitMap: TripExpenseSplitValues = useMemo(() => {
    const out: TripExpenseSplitValues = {};
    for (const [k, raw] of Object.entries(downValues)) {
      const amt = parseMoneyInput(raw);
      if (amt > 0) out[k] = amt;
    }
    return out;
  }, [downValues]);

  const liveUpCustomItems: TripCustomExpenseItem[] = useMemo(
    () =>
      upCustomRows.map((item) => ({
        id: item.id,
        title: item.title.trim(),
        amount: parseMoneyInput(item.amount),
        ...(item.isLocked ? { isLocked: true } : {}),
      })),
    [upCustomRows]
  );

  const liveDownCustomItems: TripCustomExpenseItem[] = useMemo(
    () =>
      downCustomRows.map((item) => ({
        id: item.id,
        title: item.title.trim(),
        amount: parseMoneyInput(item.amount),
        ...(item.isLocked ? { isLocked: true } : {}),
      })),
    [downCustomRows]
  );

  const liveUpTotal = useMemo(() => {
    const catSum = Object.values(liveUpSplitMap).reduce((s, v) => s + v, 0);
    const cusSum = liveUpCustomItems.reduce((s, i) => s + i.amount, 0);
    return Math.round((catSum + cusSum) * 100) / 100;
  }, [liveUpSplitMap, liveUpCustomItems]);

  const liveDownTotal = useMemo(() => {
    const catSum = Object.values(liveDownSplitMap).reduce((s, v) => s + v, 0);
    const cusSum = liveDownCustomItems.reduce((s, i) => s + i.amount, 0);
    return Math.round((catSum + cusSum) * 100) / 100;
  }, [liveDownSplitMap, liveDownCustomItems]);

  const liveOfficeCreditItems: WaybillCustomEntry[] = useMemo(
    () =>
      officeCreditRows.map((item) => ({
        id: item.id,
        side: 'credit',
        title: item.title.trim(),
        amount: parseMoneyInput(item.amount),
        ...(item.isLocked ? { isLocked: true } : {}),
        ...(item.presetId ? { presetId: item.presetId } : {}),
      })),
    [officeCreditRows]
  );

  const liveOfficeDebitItems: WaybillCustomEntry[] = useMemo(
    () =>
      officeDebitRows.map((item) => ({
        id: item.id,
        side: 'debit',
        title: item.title.trim(),
        amount: parseMoneyInput(item.amount),
        ...(item.isLocked ? { isLocked: true } : {}),
        ...(item.presetId ? { presetId: item.presetId } : {}),
      })),
    [officeDebitRows]
  );

  const liveUpCollection = activeRow?.upCollection || 0;
  const liveDownCollection = activeRow?.downCollection || 0;
  const liveFuelPaid =
    activeRow?.fuelPaidExpense ??
    computeFuelPaidForVehicle(selectedVehicleId, selectedVehicleRegNo, linkedReconciliationId);
  const liveVehicleRentTotal = activeRow?.vehicleRentTotal || 0;

  const liveSettlement = useMemo(
    () =>
      computeWaybillSettlement({
        upCollection: liveUpCollection,
        upTripExpense: liveUpTotal,
        fuelPaidExpense: liveFuelPaid,
        downCollection: liveDownCollection,
        downTripExpense: liveDownTotal,
        vehicleRentTotal: liveVehicleRentTotal,
        officeCreditItems: liveOfficeCreditItems,
        officeDebitItems: liveOfficeDebitItems,
      }),
    [
      liveUpCollection,
      liveUpTotal,
      liveFuelPaid,
      liveDownCollection,
      liveDownTotal,
      liveVehicleRentTotal,
      liveOfficeCreditItems,
      liveOfficeDebitItems,
    ]
  );

  const buildDepositTableSummary = useCallback(
    (direction: 'UP' | 'DOWN'): DepositTableSummary => {
      const dirCounters = counters.filter((c) => c.tripDirection === direction);
      const breakdown =
        direction === 'UP'
          ? activeRow?.upCounterBreakdown || []
          : activeRow?.downCounterBreakdown || [];
      const consumedIdx = new Set<number>();
      const lines: DepositTableLine[] = [];

      for (const cnt of dirCounters) {
        let seatsCount = 0;
        let netSeat = 0;
        breakdown.forEach((b, idx) => {
          if (consumedIdx.has(idx)) return;
          const idMatch = b.counterId && cnt.id && b.counterId === cnt.id;
          const codeMatch =
            b.counterCode &&
            cnt.code &&
            b.counterCode.trim().toLowerCase() === cnt.code.trim().toLowerCase();
          const nameMatch =
            b.counterName &&
            cnt.name &&
            b.counterName.trim().toLowerCase() === cnt.name.trim().toLowerCase();
          if (idMatch || codeMatch || nameMatch) {
            consumedIdx.add(idx);
            seatsCount += Math.max(0, Number(b.seatsCount) || 0);
            netSeat += Math.max(0, Number(b.netSeatFare) || 0);
          }
        });
        lines.push({
          key: `cnt-${cnt.id}`,
          label: cnt.name,
          seatsCount,
          amount: Math.round(netSeat * 100) / 100,
        });
      }

      // Include any extra counter breakdowns not matched to configured direction counters
      breakdown.forEach((b, idx) => {
        if (consumedIdx.has(idx)) return;
        lines.push({
          key: `extra-${b.counterId || b.counterCode || b.counterName}-${idx}`,
          label: b.counterName || 'অন্যান্য কাউন্টার',
          seatsCount: Math.max(0, Number(b.seatsCount) || 0),
          amount: Math.round(Math.max(0, Number(b.netSeatFare) || 0) * 100) / 100,
        });
      });

      const summedSeats = lines.reduce((s, r) => s + r.seatsCount, 0);
      const summedNetSeat = lines.reduce((s, r) => s + r.amount, 0);
      const expectedCollection = direction === 'UP' ? liveUpCollection : liveDownCollection;
      const expectedCargo =
        direction === 'UP'
          ? activeRow?.upCargoCollection ?? breakdown.reduce((s, b) => s + (b.cargoFare || 0), 0)
          : activeRow?.downCargoCollection ?? breakdown.reduce((s, b) => s + (b.cargoFare || 0), 0);
      const expectedSeatTotal = Math.max(
        0,
        direction === 'UP'
          ? activeRow?.upSeatCollection ?? expectedCollection - expectedCargo
          : activeRow?.downSeatCollection ?? expectedCollection - expectedCargo
      );

      const remainderSeat = Math.round((expectedSeatTotal - summedNetSeat) * 100) / 100;
      if (remainderSeat > 0.01) {
        const tripSeats =
          direction === 'UP'
            ? Number(activeRow?.upTrip?.totalBookedSeats) || 0
            : Number(activeRow?.downTrip?.totalBookedSeats) || 0;
        lines.push({
          key: 'direct-seat-remainder',
          label: 'সরাসরি / রোড সিট বুকিং',
          seatsCount: Math.max(0, tripSeats - summedSeats),
          amount: remainderSeat,
        });
      }

      lines.push({
        key: 'cargo-booking',
        label: 'মাল বুকিং',
        seatsCount: 0,
        amount: Math.round(Math.max(0, expectedCargo) * 100) / 100,
        isCargo: true,
      });

      const totalSeats = lines.reduce(
        (s, r) => (r.isCargo ? s : s + Math.max(0, r.seatsCount)),
        0
      );
      const totalAmount = Math.round(
        lines.reduce((s, r) => s + Math.max(0, r.amount), 0) * 100
      ) / 100;

      return { lines, totalSeats, totalAmount };
    },
    [counters, activeRow, liveUpCollection, liveDownCollection]
  );

  const upDepositData = useMemo(
    () => buildDepositTableSummary('UP'),
    [buildDepositTableSummary]
  );
  const downDepositData = useMemo(
    () => buildDepositTableSummary('DOWN'),
    [buildDepositTableSummary]
  );

  // Lock handlers (Admin-Only Unlock!)
  const warnUnlockAdminOnly = () => {
    setErrorMsg(
      'লকড করা খাতের অ্যামাউন্ট বা তালা শুধুমাত্র সিস্টেম এডমিনিস্ট্রেটর আনলক বা পরিবর্তন করতে পারবেন।'
    );
  };

  const toggleCategoryLock = (part: 'UP' | 'DOWN', catId: string) => {
    if (!canEdit) return;
    const isCurrentlyLocked =
      part === 'UP' ? lockedUpKeys.includes(catId) : lockedDownKeys.includes(catId);
    if (isCurrentlyLocked && !isMasterAdminLockControl) {
      warnUnlockAdminOnly();
      return;
    }
    setErrorMsg('');
    if (part === 'UP') {
      setLockedUpKeys((prev) =>
        prev.includes(catId) ? prev.filter((k) => k !== catId) : [...prev, catId]
      );
    } else {
      setLockedDownKeys((prev) =>
        prev.includes(catId) ? prev.filter((k) => k !== catId) : [...prev, catId]
      );
    }
  };

  const toggleCustomLock = (part: 'UP' | 'DOWN', rowId: string) => {
    if (!canEdit) return;
    const list = part === 'UP' ? upCustomRows : downCustomRows;
    const target = list.find((r) => r.id === rowId);
    if (target?.isLocked && !isMasterAdminLockControl) {
      warnUnlockAdminOnly();
      return;
    }
    setErrorMsg('');
    const setter = part === 'UP' ? setUpCustomRows : setDownCustomRows;
    setter((prev) =>
      prev.map((r) => (r.id === rowId ? { ...r, isLocked: !r.isLocked } : r))
    );
  };

  const toggleOfficeRowLock = (side: WaybillSide, rowId: string) => {
    if (!canEdit) return;
    const list = side === 'credit' ? officeCreditRows : officeDebitRows;
    const target = list.find((r) => r.id === rowId);
    if (target?.isLocked && !isMasterAdminLockControl) {
      warnUnlockAdminOnly();
      return;
    }
    setErrorMsg('');
    const setter = side === 'credit' ? setOfficeCreditRows : setOfficeDebitRows;
    setter((prev) =>
      prev.map((r) => (r.id === rowId ? { ...r, isLocked: !r.isLocked } : r))
    );
  };

  const handleAddTripCustomRow = (part: 'UP' | 'DOWN') => {
    if (!canEdit) return;
    const row: EditableCustomRow = {
      id: `${part.toLowerCase()}cexp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: '',
      amount: '',
      isLocked: false,
    };
    if (part === 'UP') setUpCustomRows((prev) => [...prev, row]);
    else setDownCustomRows((prev) => [...prev, row]);
  };

  const handleAddOfficeRow = (side: WaybillSide, preset?: WaybillOfficePresetItem) => {
    if (!canEdit) return;
    const row: EditableWaybillRow = {
      id: `${side === 'credit' ? 'wbcred' : 'wbdeb'}-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 6)}`,
      side,
      title: preset?.title || '',
      amount: preset && preset.defaultAmount > 0 ? String(preset.defaultAmount) : '',
      isLocked: preset ? Boolean(preset.isLocked) : false,
      presetId: preset?.id,
    };
    if (side === 'credit') setOfficeCreditRows((prev) => [...prev, row]);
    else setOfficeDebitRows((prev) => [...prev, row]);
  };

  const handleRemoveOfficeRow = (side: WaybillSide, rowId: string) => {
    if (!canEdit) return;
    const list = side === 'credit' ? officeCreditRows : officeDebitRows;
    const target = list.find((r) => r.id === rowId);
    if (target?.isLocked) {
      warnUnlockAdminOnly();
      return;
    }
    const setter = side === 'credit' ? setOfficeCreditRows : setOfficeDebitRows;
    setter((prev) => prev.filter((x) => x.id !== rowId));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setErrorMsg('');
    setSuccessMsg('');

    if (!selectedVehicleRegNo.trim()) {
      setErrorMsg('দয়া করে একটি গাড়ি নাম্বার নির্বাচন করুন।');
      return;
    }

    for (const item of upCustomRows) {
      if (parseMoneyInput(item.amount) > 0 && !item.title.trim()) {
        setErrorMsg('আপ ট্রিপের অতিরিক্ত খরচের নামের ঘরে বিবরণ লিখুন।');
        return;
      }
    }
    for (const item of downCustomRows) {
      if (parseMoneyInput(item.amount) > 0 && !item.title.trim()) {
        setErrorMsg('ডাউন ট্রিপের অতিরিক্ত খরচের নামের ঘরে বিবরণ লিখুন।');
        return;
      }
    }
    for (const item of officeCreditRows) {
      if (parseMoneyInput(item.amount) > 0 && !item.title.trim()) {
        setErrorMsg('বাম পাশের (জমা) অতিরিক্ত খাতের নাম লিখুন।');
        return;
      }
    }
    for (const item of officeDebitRows) {
      if (parseMoneyInput(item.amount) > 0 && !item.title.trim()) {
        setErrorMsg('ডান পাশের (খরচ) অফিস/কাউন্টার খাতের নাম লিখুন।');
        return;
      }
    }

    setSaving(true);
    try {
      const res = await api.saveTripExpense({
        id: editingExpenseId,
        operationalDate: date,
        vehicleId: selectedVehicleId || undefined,
        vehicleRegNo: selectedVehicleRegNo.trim(),
        supervisor: selectedSupervisor.trim() || undefined,
        upTripId: linkedUpTripId,
        downTripId: linkedDownTripId,
        reconciliationId: linkedReconciliationId,
        upExpenses: liveUpSplitMap,
        downExpenses: liveDownSplitMap,
        upCustomExpenses: liveUpCustomItems.filter(
          (i) => i.title.length > 0 || i.amount > 0 || i.isLocked
        ),
        downCustomExpenses: liveDownCustomItems.filter(
          (i) => i.title.length > 0 || i.amount > 0 || i.isLocked
        ),
        lockedUpKeys,
        lockedDownKeys,
        officeCreditItems: liveOfficeCreditItems.filter(
          (i) => i.title.length > 0 || i.amount > 0 || i.isLocked
        ),
        officeDebitItems: liveOfficeDebitItems.filter(
          (i) => i.title.length > 0 || i.amount > 0 || i.isLocked
        ),
        waybillSummary: liveSettlement,
        notes: notes.trim(),
      });
      setEditingExpenseId(res.expense.id);
      const outcomeLabel =
        liveSettlement.finalDirection === 'OFFICE_PAY'
          ? `মোট দেনা ${formatTaka(liveSettlement.finalNetAmount)} (অফিস প্রদান করুন)`
          : liveSettlement.finalDirection === 'SUPERVISOR_DEPOSIT'
          ? `মোট জমা ${formatTaka(liveSettlement.finalNetAmount)} (সুপারভাইজার জমা দিন)`
          : 'হিসাব সমান (৳ ০)';
      setSuccessMsg(
        `গাড়ি "${res.expense.vehicleRegNo}" (${formatBengaliDate(date)}) এর ৩-অংশ ওয়েবিল সংরক্ষিত হয়েছে — ${outcomeLabel}`
      );
      await loadData();
    } catch (err: any) {
      setErrorMsg(err.message || 'ওয়েবিল সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setSaving(false);
    }
  };

  const handlePrint = () => {
    if (!selectedVehicleRegNo) {
      setErrorMsg('প্রিন্ট করার জন্য আগে একটি গাড়ি নির্বাচন করুন।');
      return;
    }
    printElementById(
      'printable-waybill-accounting-sheet',
      `ওয়েবিল-${selectedVehicleRegNo}-${date}`,
      'legal-portrait'
    );
  };

  const handleDownloadPDF = async () => {
    if (!selectedVehicleRegNo) {
      setErrorMsg('পিডিএফ করার জন্য আগে একটি গাড়ি নির্বাচন করুন।');
      return;
    }
    try {
      await downloadElementAsPDF(
        'printable-waybill-accounting-sheet',
        `Waybill-${selectedVehicleRegNo}-${date}.pdf`,
        'portrait',
        'legal'
      );
    } catch {
      handlePrint();
    }
  };

  const hasManualVehicleRentCreditRow = useMemo(
    () =>
      officeCreditRows.some(
        (r) =>
          r.presetId === 'manual-vehicle-rent' ||
          r.title.includes('গাড়ি ভাড়া')
      ),
    [officeCreditRows]
  );

  const availableCreditPresets = useMemo(
    () =>
      enabledPresets.filter(
        (p) =>
          p.side === 'credit' &&
          !officeCreditRows.some((r) => r.presetId === p.id || r.title.trim() === p.title)
      ),
    [enabledPresets, officeCreditRows]
  );

  const availableDebitPresets = useMemo(
    () =>
      enabledPresets.filter(
        (p) =>
          p.side === 'debit' &&
          !officeDebitRows.some((r) => r.presetId === p.id || r.title.trim() === p.title)
      ),
    [enabledPresets, officeDebitRows]
  );

  const companyName = user?.company?.name || 'Transport Organization Management System';
  const activeCompanyLogoUrl = resolveCompanyPrintLogoUrl(user?.company);

  const formatTripCheckerSummary = (trip?: {
    checkerCounterSeats?: number | null;
    checkerRoadSeats?: number | null;
  }) => {
    if (!trip) return '—';
    const hasCounter = typeof trip.checkerCounterSeats === 'number';
    const hasRoad = typeof trip.checkerRoadSeats === 'number';
    if (!hasCounter && !hasRoad) return '—';
    const cnt = Number(trip.checkerCounterSeats || 0);
    const rd = Number(trip.checkerRoadSeats || 0);
    return `(${toBengaliDigits(cnt)}+${toBengaliDigits(rd)}=${toBengaliDigits(cnt + rd)})`;
  };
  const upCheckerText = formatTripCheckerSummary(activeRow?.upTrip);
  const downCheckerText = formatTripCheckerSummary(activeRow?.downTrip);
  const combinedCheckerBannerText = `আপ: ${upCheckerText} · ডাউন: ${downCheckerText}`;

  const upExpRowCount = activeCategories.length + liveUpCustomItems.length + 1;
  const downExpRowCount = activeCategories.length + liveDownCustomItems.length + 1;
  const maxPartRows = Math.max(
    upDepositData.lines.length,
    downDepositData.lines.length,
    upExpRowCount,
    downExpRowCount
  );
  const part3LeftCount =
    (liveSettlement.autoUpCredit > 0 ? 1 : 0) +
    (liveSettlement.autoDownCredit > 0 ? 1 : 0) +
    liveOfficeCreditItems.length;
  const part3RightCount =
    (liveSettlement.autoUpDebit > 0 ? 1 : 0) +
    (liveSettlement.autoDownDebit > 0 ? 1 : 0) +
    liveOfficeDebitItems.length;
  const maxPart3Rows = Math.max(part3LeftCount, part3RightCount, 3);

  return (
    <div className="space-y-2.5">
      {/* Top Toolbar Card */}
      <div className="bg-white dark:bg-[#0f1d36] rounded-xl border border-slate-200 dark:border-[#1e3358] p-2.5 sm:p-3">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-[#1d4ed8] dark:text-[#00f0ff] shrink-0" />
              <span className="truncate">৩-অংশ ওয়েবিল রিপোর্ট ও অফিস হিসাব নিষ্পত্তি</span>
            </h2>
            <p className="hidden sm:block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
              অংশ ১ (আপ ট্রিপ) · অংশ ২ (ডাউন ট্রিপ) · অংশ ৩ (অফিস ও অতিরিক্ত খাতের হিসাব)
            </p>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto flex-nowrap pb-0.5">
            <div className="flex items-center gap-1 bg-[#f8fafc] dark:bg-[#0b162c] border border-slate-300 dark:border-[#1e3358] rounded-lg px-2 py-1 shrink-0 whitespace-nowrap">
              <Calendar className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#00f0ff] shrink-0" />
              <DateInput
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                  setSelectedVehicleId('');
                  setSelectedVehicleRegNo('');
                  setEditingExpenseId(undefined);
                }}
                className="bg-transparent text-[11px] font-bold text-slate-900 dark:text-white outline-none"
              />
            </div>

            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              className="min-h-[32px] px-2.5 py-1 rounded-lg vms-bevel-btn vms-glow-cyan text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#0284c7] dark:text-[#00f0ff] ${loading ? 'animate-spin' : ''}`} />
              <span className="vms-neon-label">রিফ্রেশ</span>
            </button>

            <button
              type="button"
              onClick={() => setShowPresetManager(true)}
              className="min-h-[32px] px-2.5 py-1 rounded-lg vms-bevel-btn vms-glow-blue text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Lock className="w-3.5 h-3.5 text-[#1d63ff] dark:text-[#2b95ff]" />
              <span className="vms-neon-label">অফিস প্রিসেট</span>
            </button>

            {canManageCategories && (
              <button
                type="button"
                onClick={() => setShowCatManager(true)}
                className="min-h-[32px] px-2.5 py-1 rounded-lg vms-bevel-btn vms-glow-emerald text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#00a854] dark:text-[#00ff7f]" />
                <span className="vms-neon-label">খাত ও এমাউন্ট</span>
              </button>
            )}

            {onOpenExpenseFactory && (
              <button
                type="button"
                onClick={onOpenExpenseFactory}
                className="min-h-[32px] px-2.5 py-1 rounded-lg vms-bevel-btn vms-glow-amber text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Lock className="w-3.5 h-3.5 text-[#d97706] dark:text-[#ffd000]" />
                <span className="vms-neon-label">ডাটা ফ্যাক্টরী</span>
              </button>
            )}

            <button
              type="button"
              onClick={handlePrint}
              className="min-h-[32px] px-2.5 py-1 rounded-lg vms-bevel-btn vms-glow-blue text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5 text-[#1d63ff] dark:text-[#2b95ff]" />
              <span className="vms-neon-label">প্রিন্ট</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPDF}
              className="min-h-[32px] px-2.5 py-1 rounded-lg vms-bevel-btn vms-glow-rose text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5 text-[#e11d48] dark:text-[#ff4769]" />
              <span className="vms-neon-label">PDF</span>
            </button>
          </div>
        </div>

        {/* Vehicle & Supervisor Selector Strip */}
        <div className="mt-3 pt-3 border-t border-slate-200 dark:border-[#1e3358] grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
          <div className="md:col-span-4">
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              গাড়ি নির্বাচন করুন (ছোট থেকে বড় ক্রম)
            </label>
            <div className="relative">
              <select
                value={selectedVehicleId}
                onChange={(e) => handleVehicleDropdownChange(e.target.value)}
                className="w-full px-3 py-2 bg-[#f8fafc] dark:bg-[#0b162c] border border-slate-300 dark:border-[#1e3358] rounded-xl text-xs font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8]"
              >
                <option value="">— গাড়ি নির্বাচন করুন —</option>
                {sortedVehicles.map((v) => {
                  const hasTripOnDate = unifiedRows.some(
                    (r) =>
                      r.vehicleId === v.id ||
                      normalizeRegNo(r.vehicleRegNo) === normalizeRegNo(v.regNo)
                  );
                  return (
                    <option key={v.id} value={v.id}>
                      {v.regNo}
                      {hasTripOnDate ? ' (ট্রিপ আছে)' : ''}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          <div className="md:col-span-4">
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              সুপারভাইজার (বর্ণানুক্রমিক)
            </label>
            <select
              value={selectedSupervisor}
              disabled={!canEdit}
              onChange={(e) => setSelectedSupervisor(e.target.value)}
              className="w-full px-3 py-2 bg-[#f8fafc] dark:bg-[#0b162c] border border-slate-300 dark:border-[#1e3358] rounded-xl text-xs font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8] disabled:opacity-75"
            >
              <option value="">— সুপারভাইজার নির্বাচন করুন —</option>
              {selectedSupervisor &&
                !sortedSupervisors.some((s) => s.name === selectedSupervisor) && (
                  <option value={selectedSupervisor}>{selectedSupervisor}</option>
                )}
              {sortedSupervisors.map((s) => (
                <option key={s.id} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4 flex flex-wrap items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 md:justify-end">
            <span className="px-2 py-0.5 vms-info-chip text-[11px] font-bold">
              তারিখ: {formatBengaliDate(date)}
            </span>
            {activeRow && (
              <span className="px-2 py-0.5 vms-info-chip text-[11px] font-bold truncate max-w-[230px]">
                {activeRow.routeLabel}
              </span>
            )}
            <span className="px-2 py-0.5 vms-info-chip vms-glow-cyan text-[11px] font-extrabold tabular-nums">
              চেকার: {combinedCheckerBannerText}
            </span>
          </div>
        </div>
      </div>

      {/* Feedback Messages */}
      {errorMsg && (
        <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-700 text-rose-700 dark:text-rose-300 rounded-xl text-xs font-bold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {successMsg && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 rounded-xl text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Daily Vehicle Quick Switcher (Route Drawers) */}
      {!loading && unifiedRows.length > 0 && (
        <div className="bg-white dark:bg-[#0f1d36] rounded-xl border border-slate-200 dark:border-[#1e3358] overflow-hidden">
          <div className="px-3 py-2 border-b border-slate-200 dark:border-[#1e3358] flex items-center justify-between gap-2 flex-nowrap overflow-x-auto">
            <span className="text-xs font-extrabold text-slate-900 dark:text-white whitespace-nowrap shrink-0">
              {formatBengaliDate(date)} — রুট ভিত্তিক গাড়ি ওয়েবিল ({toBengaliDigits(unifiedRows.length)} টি)
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const next: Record<string, boolean> = {};
                  waybillRouteGroups.forEach((g) => {
                    next[g.routeLabel] = true;
                  });
                  setExpandedWaybillRoutes(next);
                }}
                className="px-2 py-1 rounded vms-bevel-btn vms-glow-blue text-[10px] font-bold whitespace-nowrap cursor-pointer"
              >
                <span className="vms-neon-label">সব খুলুন</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next: Record<string, boolean> = {};
                  waybillRouteGroups.forEach((g) => {
                    next[g.routeLabel] = false;
                  });
                  setExpandedWaybillRoutes(next);
                }}
                className="px-2 py-1 rounded vms-bevel-btn text-[10px] font-bold whitespace-nowrap cursor-pointer"
              >
                <span className="vms-neon-label">সব বন্ধ করুন</span>
              </button>
            </div>
          </div>

          <div className="p-2 space-y-1.5">
            {waybillRouteGroups.map((group, gIdx) => {
              const hasSelectedVehicle = group.items.some(
                (r) => normalizeRegNo(r.vehicleRegNo) === normalizeRegNo(selectedVehicleRegNo)
              );
              const isOpen =
                expandedWaybillRoutes[group.routeLabel] !== undefined
                  ? expandedWaybillRoutes[group.routeLabel]
                  : hasSelectedVehicle || gIdx === 0;
              const savedCount = group.items.filter((r) => Boolean(r.expense)).length;

              return (
                <div
                  key={group.routeLabel}
                  className="border border-slate-200 dark:border-[#1e3358] rounded-lg overflow-hidden bg-white dark:bg-[#0b162c]"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedWaybillRoutes((prev) => ({
                        ...prev,
                        [group.routeLabel]: !isOpen,
                      }))
                    }
                    className="w-full px-3 py-2 bg-[#eff6ff] dark:bg-[#132445] hover:bg-[#dbeafe] dark:hover:bg-[#19305c] flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {isOpen ? (
                        <ChevronDown className="w-4 h-4 text-[#1d4ed8] dark:text-[#38bdf8] shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-[#1d4ed8] dark:text-[#38bdf8] shrink-0" />
                      )}
                      <span className="text-xs font-extrabold text-[#1e3a8a] dark:text-white truncate">
                        {group.routeLabel}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-[10.5px] font-bold shrink-0 whitespace-nowrap tabular-nums">
                      <span className="text-[#1d4ed8] dark:text-[#38bdf8]">
                        {toBengaliDigits(group.items.length)} গাড়ি
                      </span>
                      <span className="text-emerald-700 dark:text-[#00ff88]">
                        সংরক্ষিত: {toBengaliDigits(savedCount)}
                      </span>
                    </div>
                  </button>

                  {isOpen && (
                    <div className="overflow-x-auto border-t border-slate-200 dark:border-[#1e3358]">
                      <table className="w-full text-left">
                        <thead>
                          <tr>
                            <th>ক্রম</th>
                            <th>গাড়ি</th>
                            <th>সুপারভাইজার</th>
                            <th className="text-right">অংশ ১ (আপ)</th>
                            <th className="text-right">অংশ ২ (ডাউন)</th>
                            <th className="text-right">গাড়ি ভাড়া</th>
                            <th className="text-right">মোট জমা</th>
                            <th className="text-right">মোট খরচ</th>
                            <th className="text-right">চূড়ান্ত নিষ্পত্তি</th>
                          </tr>
                        </thead>
                        <tbody>
                          {group.items.map((row, idx) => {
                            const isSelected =
                              normalizeRegNo(row.vehicleRegNo) === normalizeRegNo(selectedVehicleRegNo);
                            const st = row.settlement;
                            return (
                              <tr
                                key={row.key}
                                onClick={() => handleSelectRow(row)}
                                className={`cursor-pointer transition-colors ${
                                  isSelected ? 'ring-1 ring-inset ring-[#1d4ed8] bg-[#eff6ff] dark:bg-[#162c54]' : ''
                                }`}
                              >
                                <td className="font-mono tabular-nums">{toBengaliDigits(idx + 1)}</td>
                                <td className="font-extrabold whitespace-nowrap">
                                  <div className="flex items-center gap-1.5">
                                    <span>{row.vehicleRegNo}</span>
                                    {row.expense ? (
                                      <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-[#00ff88] text-[9.5px] font-extrabold">
                                        সংরক্ষিত
                                      </span>
                                    ) : (
                                      <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-[9.5px] font-bold">
                                        বাকি
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="whitespace-nowrap">{row.supervisor || '—'}</td>
                                <td
                                  className={`text-right font-mono tabular-nums font-bold ${
                                    st.upNetResult < 0
                                      ? 'text-rose-600 dark:text-[#ff3b5c]'
                                      : 'text-emerald-700 dark:text-[#00ff88]'
                                  }`}
                                >
                                  {st.upNetResult < 0 ? 'দেনা ' : 'জমা '}
                                  {formatTaka(Math.abs(st.upNetResult))}
                                </td>
                                <td
                                  className={`text-right font-mono tabular-nums font-bold ${
                                    st.downNetResult < 0
                                      ? 'text-rose-600 dark:text-[#ff3b5c]'
                                      : 'text-emerald-700 dark:text-[#00ff88]'
                                  }`}
                                >
                                  {st.downNetResult < 0 ? 'দেনা ' : 'জমা '}
                                  {formatTaka(Math.abs(st.downNetResult))}
                                </td>
                                <td className="text-right font-mono tabular-nums">
                                  {formatTaka(row.vehicleRentTotal)}
                                </td>
                                <td className="text-right font-mono tabular-nums font-bold text-[#1d4ed8] dark:text-[#38bdf8]">
                                  {formatTaka(st.finalCreditTotal)}
                                </td>
                                <td className="text-right font-mono tabular-nums font-bold text-rose-600 dark:text-[#ff3b5c]">
                                  {formatTaka(st.finalDebitTotal)}
                                </td>
                                <td
                                  className={`text-right font-mono tabular-nums font-extrabold whitespace-nowrap ${
                                    st.finalDirection === 'OFFICE_PAY'
                                      ? 'text-rose-600 dark:text-[#ff3b5c]'
                                      : st.finalDirection === 'SUPERVISOR_DEPOSIT'
                                      ? 'text-emerald-700 dark:text-[#00ff88]'
                                      : 'text-slate-600'
                                  }`}
                                >
                                  {st.finalDirection === 'OFFICE_PAY'
                                    ? `দেনা ${formatTaka(st.finalNetAmount)} (অফিস প্রদান)`
                                    : st.finalDirection === 'SUPERVISOR_DEPOSIT'
                                    ? `জমা ${formatTaka(st.finalNetAmount)} (সুপারভাইজার দিন)`
                                    : 'সমান (৳ ০)'}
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
          </div>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && (
        <div className="bg-white dark:bg-[#0f1d36] rounded-xl border border-slate-200 dark:border-[#1e3358] p-6 space-y-3 animate-pulse">
          <div className="h-5 w-1/3 bg-slate-200 dark:bg-[#1e3358] rounded" />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="h-44 bg-slate-100 dark:bg-[#0b162c] rounded-xl" />
            <div className="h-44 bg-slate-100 dark:bg-[#0b162c] rounded-xl" />
          </div>
          <div className="h-52 bg-slate-100 dark:bg-[#0b162c] rounded-xl" />
        </div>
      )}

      {/* Empty State */}
      {!loading && !selectedVehicleRegNo && unifiedRows.length === 0 && (
        <div className="bg-white dark:bg-[#0f1d36] rounded-xl border border-slate-200 dark:border-[#1e3358] p-8 text-center space-y-3">
          <Bus className="w-10 h-10 text-slate-400 mx-auto" />
          <div className="text-sm font-extrabold text-slate-800 dark:text-slate-100">
            {formatBengaliDate(date)} তারিখে কোনো ট্রিপ বা ওয়েবিল পাওয়া যায়নি
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            ওপরের ড্রপডাউন থেকে যেকোনো গাড়ি নির্বাচন করে সরাসরি নতুন ৩-অংশ ওয়েবিল তৈরি করতে পারেন অথবা অন্য তারিখ বেছে নিন।
          </p>
        </div>
      )}

      {/* Main 3-Part Waybill Accounting Form */}
      {!loading && selectedVehicleRegNo && (
        <form onSubmit={handleSave} className="space-y-4">
          {/* PART 1: UP TRIP WAYBILL SHEET (LEFT: জমার বিবরণ | RIGHT: খরচের বিবরণ) */}
          <div className="bg-white dark:bg-[#0f1d36] rounded-xl border border-slate-300 dark:border-[#1e3358] overflow-hidden">
            {/* Photo-style Trip Header Strip */}
            <div className="px-4 py-2.5 bg-[#f8fafc] dark:bg-[#0b162c] border-b border-slate-300 dark:border-[#1e3358] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <ArrowUpCircle className="w-4 h-4 text-[#1d4ed8] dark:text-[#00f0ff] shrink-0" />
                <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                  অংশ ১: আপ ট্রিপ ওয়েবিল
                </span>
                <span className="text-xs font-bold text-[#1d4ed8] dark:text-[#38bdf8] truncate">
                  — {activeRow?.upTrip?.routeName || activeRow?.routeLabel || 'আপ রুট'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                <span>গাড়ি নং: {selectedVehicleRegNo}</span>
                <span>
                  ছাড়ার সময়:{' '}
                  {activeRow?.upTrip?.departureTime
                    ? formatTime12Hour(activeRow.upTrip.departureTime)
                    : '—'}
                </span>
                <span>
                  সুপারভাইজার: {activeRow?.upTrip?.supervisor || selectedSupervisor || '—'}
                </span>
                <span className="px-2 py-0.5 vms-info-chip vms-glow-blue text-[10.5px] font-extrabold tabular-nums">
                  চেকার: {upCheckerText}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-300 dark:divide-[#1e3358] items-stretch">
              {/* LEFT SIDE: জমার বিবরণ (Counter Seat Bookings + মাল বুকিং) */}
              <div className="flex flex-col justify-between min-w-0">
                <div>
                  <div className="bg-[#1d4ed8] text-white px-3.5 py-2 flex items-center justify-between">
                    <span className="text-xs font-black tracking-wide">জমার বিবরণ (বাম পাশ)</span>
                    <span className="text-[11px] font-bold text-[#dbeafe]">
                      কাউন্টার সিট ও মাল বুকিং
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-[#eff6ff] dark:bg-[#0b162c] text-[#1e3a8a] dark:text-[#93c5fd] border-b border-slate-300 dark:border-[#1e3358]">
                          <th className="px-3 py-2 text-left font-extrabold border-r border-slate-200 dark:border-[#1e3358]">
                            বিবরণ
                          </th>
                          <th className="px-2.5 py-2 text-center font-extrabold border-r border-slate-200 dark:border-[#1e3358] w-24 whitespace-nowrap">
                            আসন সংখ্যা
                          </th>
                          <th className="px-3 py-2 text-right font-extrabold w-28">টাকা</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-[#1e3358]">
                        {upDepositData.lines.map((line) => (
                          <tr
                            key={line.key}
                            className={
                              line.isCargo
                                ? 'bg-[#f8fafc] dark:bg-[#0b162c]/80 font-bold'
                                : 'hover:bg-slate-50/70 dark:hover:bg-[#132544]'
                            }
                          >
                            <td className="px-3 py-1.5 font-semibold text-slate-800 dark:text-slate-100 border-r border-slate-200 dark:border-[#1e3358]">
                              {line.label}
                            </td>
                            <td className="px-2.5 py-1.5 text-center font-mono tabular-nums font-bold text-slate-700 dark:text-slate-200 border-r border-slate-200 dark:border-[#1e3358]">
                              {line.isCargo
                                ? '—'
                                : line.seatsCount > 0
                                ? toBengaliDigits(line.seatsCount)
                                : '—'}
                            </td>
                            <td className="px-3 py-1.5 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                              {line.amount > 0 ? formatTaka(line.amount) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="bg-[#1d4ed8] text-white px-3 py-2 grid grid-cols-[1fr_6rem_7rem] items-center font-black text-xs">
                  <span>মোট জমা :</span>
                  <span className="text-center font-mono tabular-nums">
                    {toBengaliDigits(upDepositData.totalSeats)}
                  </span>
                  <span className="text-right font-mono tabular-nums">
                    {formatTaka(liveUpCollection)}
                  </span>
                </div>
              </div>

              {/* RIGHT SIDE: খরচের বিবরণ (Trip Expenses + Fuel Paid) */}
              <div className="flex flex-col justify-between min-w-0">
                <div>
                  <div className="bg-[#1d4ed8] text-white px-3.5 py-2 flex items-center justify-between gap-2">
                    <span className="text-xs font-black tracking-wide">খরচের বিবরণ (ডান পাশ)</span>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => handleAddTripCustomRow('UP')}
                        className="px-2 py-0.5 rounded vms-bevel-btn vms-glow-cyan text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="w-3 h-3 text-[#0284c7] dark:text-[#00f0ff]" />
                        <span className="vms-neon-label">অতিরিক্ত খাত</span>
                      </button>
                    )}
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-[#eff6ff] dark:bg-[#0b162c] text-[#1e3a8a] dark:text-[#93c5fd] border-b border-slate-300 dark:border-[#1e3358]">
                          <th className="px-3 py-2 text-left font-extrabold border-r border-slate-200 dark:border-[#1e3358]">
                            বিবরণ
                          </th>
                          <th className="px-2 py-2 text-center font-extrabold border-r border-slate-200 dark:border-[#1e3358] w-24 whitespace-nowrap">
                            ক্রমিক / লক
                          </th>
                          <th className="px-3 py-2 text-right font-extrabold w-32">টাকা</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-[#1e3358]">
                        {activeCategories.map((cat, idx) => {
                          const isLocked = lockedUpKeys.includes(cat.id);
                          return (
                            <tr key={cat.id} className="hover:bg-slate-50/70 dark:hover:bg-[#132544]">
                              <td className="px-3 py-1.5 font-semibold text-slate-800 dark:text-slate-100 border-r border-slate-200 dark:border-[#1e3358]">
                                {cat.label}
                              </td>
                              <td className="px-2 py-1 text-center border-r border-slate-200 dark:border-[#1e3358]">
                                <div className="inline-flex items-center justify-center gap-1.5">
                                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                    {toBengaliDigits(idx + 1)}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => toggleCategoryLock('UP', cat.id)}
                                    disabled={!canEdit}
                                    className={`p-1 rounded border cursor-pointer disabled:opacity-50 ${
                                      isLocked
                                        ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300'
                                        : 'bg-white dark:bg-[#0b162c] border-slate-200 dark:border-[#1e3358] text-slate-400 hover:text-slate-700'
                                    }`}
                                    title={
                                      isLocked
                                        ? 'লকড (শুধু সিস্টেম এডমিন আনলক করতে পারবেন)'
                                        : 'লক করুন'
                                    }
                                  >
                                    {isLocked ? (
                                      <Lock className="w-3 h-3" />
                                    ) : (
                                      <Unlock className="w-3 h-3" />
                                    )}
                                  </button>
                                </div>
                              </td>
                              <td className="px-2 py-1 text-right">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={upValues[cat.id] || ''}
                                  readOnly={!canEdit || isLocked}
                                  onChange={(e) => {
                                    if (isLocked) return;
                                    setUpValues((prev) => ({
                                      ...prev,
                                      [cat.id]: e.target.value,
                                    }));
                                  }}
                                  placeholder="০"
                                  className={`w-full px-2 py-1 border rounded text-xs font-bold text-right font-mono tabular-nums outline-none ${
                                    isLocked
                                      ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-300 dark:border-amber-700 text-slate-800 dark:text-amber-200 cursor-not-allowed'
                                      : 'bg-[#f8fafc] dark:bg-[#0b162c] border-slate-300 dark:border-[#1e3358] text-slate-900 dark:text-white focus:ring-2 focus:ring-[#1d4ed8]'
                                  }`}
                                />
                              </td>
                            </tr>
                          );
                        })}

                        {upCustomRows.map((row, idx) => (
                          <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-[#132544]">
                            <td className="px-2 py-1 border-r border-slate-200 dark:border-[#1e3358]">
                              <input
                                type="text"
                                value={row.title}
                                readOnly={!canEdit || row.isLocked}
                                onChange={(e) =>
                                  setUpCustomRows((prev) =>
                                    prev.map((x) =>
                                      x.id === row.id ? { ...x, title: e.target.value } : x
                                    )
                                  )
                                }
                                placeholder="অতিরিক্ত খরচের নাম"
                                className={`w-full px-2 py-1 border rounded text-xs font-semibold outline-none ${
                                  row.isLocked
                                    ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-300 dark:border-amber-700 cursor-not-allowed'
                                    : 'bg-[#f8fafc] dark:bg-[#0b162c] border-slate-300 dark:border-[#1e3358]'
                                }`}
                              />
                            </td>
                            <td className="px-2 py-1 text-center border-r border-slate-200 dark:border-[#1e3358]">
                              <div className="inline-flex items-center justify-center gap-1">
                                <span className="font-mono text-[11px] text-slate-500">
                                  {toBengaliDigits(activeCategories.length + idx + 1)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => toggleCustomLock('UP', row.id)}
                                  disabled={!canEdit}
                                  className={`p-1 rounded border cursor-pointer ${
                                    row.isLocked
                                      ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-700'
                                      : 'bg-white dark:bg-[#0b162c] border-slate-200 dark:border-[#1e3358] text-slate-400'
                                  }`}
                                >
                                  {row.isLocked ? (
                                    <Lock className="w-3 h-3" />
                                  ) : (
                                    <Unlock className="w-3 h-3" />
                                  )}
                                </button>
                                {canEdit && !row.isLocked && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setUpCustomRows((prev) =>
                                        prev.filter((x) => x.id !== row.id)
                                      )
                                    }
                                    className="p-1 rounded border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-rose-600 cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            </td>
                            <td className="px-2 py-1 text-right">
                              <input
                                type="text"
                                inputMode="decimal"
                                value={row.amount}
                                readOnly={!canEdit || row.isLocked}
                                onChange={(e) =>
                                  setUpCustomRows((prev) =>
                                    prev.map((x) =>
                                      x.id === row.id ? { ...x, amount: e.target.value } : x
                                    )
                                  )
                                }
                                placeholder="০"
                                className={`w-full px-2 py-1 border rounded text-xs font-bold text-right font-mono tabular-nums outline-none ${
                                  row.isLocked
                                    ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-300 dark:border-amber-700 cursor-not-allowed'
                                    : 'bg-[#f8fafc] dark:bg-[#0b162c] border-slate-300 dark:border-[#1e3358]'
                                }`}
                              />
                            </td>
                          </tr>
                        ))}

                        {canEdit && (
                          <tr>
                            <td colSpan={3} className="px-2 py-1.5 bg-[#f8fafc] dark:bg-[#0b162c]/50">
                              <button
                                type="button"
                                onClick={() => handleAddTripCustomRow('UP')}
                                className="w-full py-1 rounded-lg border border-dashed border-[#1d4ed8]/50 text-[#1d4ed8] dark:text-[#38bdf8] hover:bg-[#eff6ff] dark:hover:bg-[#132544] text-[11px] font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>আপ ট্রিপে সরাসরি নতুন খরচ যোগ করুন</span>
                              </button>
                            </td>
                          </tr>
                        )}

                        {/* Auto Fuel Expense Deduction */}
                        <tr className="bg-[#f8fafc] dark:bg-[#0b162c]/80 font-bold">
                          <td className="px-3 py-1.5 text-slate-800 dark:text-slate-100 border-r border-slate-200 dark:border-[#1e3358]">
                            <span className="inline-flex items-center gap-1.5">
                              <Fuel className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              <span>ফুয়েল খরচ (প্রদানকৃত)</span>
                            </span>
                          </td>
                          <td className="px-2 py-1.5 text-center text-[11px] text-slate-500 border-r border-slate-200 dark:border-[#1e3358]">
                            অটো
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono tabular-nums text-slate-900 dark:text-white">
                            {formatTaka(liveFuelPaid)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="bg-[#1d4ed8] text-white px-3.5 py-2 flex items-center justify-between font-black text-xs">
                  <span>মোট খরচ : (খরচ {formatTaka(liveUpTotal)} + ফুয়েল {formatTaka(liveFuelPaid)})</span>
                  <span className="font-mono tabular-nums">
                    {formatTaka(liveUpTotal + liveFuelPaid)}
                  </span>
                </div>
              </div>
            </div>

            {/* Part 1 Net Result Footer */}
            <div
              className={`px-4 py-2.5 border-t flex flex-wrap items-center justify-between gap-2 ${
                liveSettlement.upNetResult < 0
                  ? 'bg-rose-50 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                  : 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              }`}
            >
              <span className="text-xs font-extrabold">
                আপ ট্রিপ হিসাব: মোট জমা {formatTaka(liveUpCollection)} − মোট খরচ{' '}
                {formatTaka(liveUpTotal + liveFuelPaid)} →{' '}
                {liveSettlement.upNetResult < 0
                  ? 'রেজাল্ট: দেনা (ডান পাশে অটো যাবে)'
                  : 'রেজাল্ট: জমা (বাম পাশে অটো যাবে)'}
              </span>
              <span className="text-sm font-black font-mono tabular-nums">
                {liveSettlement.upNetResult < 0 ? 'দেনা = ' : 'জমা = '}
                {formatTaka(Math.abs(liveSettlement.upNetResult))}
              </span>
            </div>
          </div>

          {/* PART 2: DOWN TRIP WAYBILL SHEET (LEFT: জমার বিবরণ | RIGHT: খরচের বিবরণ) */}
          <div className="bg-white dark:bg-[#0f1d36] rounded-xl border border-slate-300 dark:border-[#1e3358] overflow-hidden">
            {/* Photo-style Trip Header Strip */}
            <div className="px-4 py-2.5 bg-[#f8fafc] dark:bg-[#0b162c] border-b border-slate-300 dark:border-[#1e3358] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <ArrowDownCircle className="w-4 h-4 text-emerald-600 dark:text-[#00ff88] shrink-0" />
                <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                  অংশ ২: ডাউন ট্রিপ ওয়েবিল
                </span>
                <span className="text-xs font-bold text-emerald-700 dark:text-[#00ff88] truncate">
                  — {activeRow?.downTrip?.routeName || activeRow?.routeLabel || 'ডাউন রুট'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                <span>গাড়ি নং: {selectedVehicleRegNo}</span>
                <span>
                  ছাড়ার সময়:{' '}
                  {activeRow?.downTrip?.departureTime
                    ? formatTime12Hour(activeRow.downTrip.departureTime)
                    : '—'}
                </span>
                <span>
                  সুপারভাইজার: {activeRow?.downTrip?.supervisor || selectedSupervisor || '—'}
                </span>
                <span className="px-2 py-0.5 vms-info-chip vms-glow-emerald text-[10.5px] font-extrabold tabular-nums">
                  চেকার: {downCheckerText}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-300 dark:divide-[#1e3358] items-stretch">
              {/* LEFT SIDE: জমার বিবরণ (Down Counter Seat Bookings + মাল বুকিং) */}
              <div className="flex flex-col justify-between min-w-0">
                <div>
                  <div className="bg-[#1d4ed8] text-white px-3.5 py-2 flex items-center justify-between">
                    <span className="text-xs font-black tracking-wide">জমার বিবরণ (বাম পাশ)</span>
                    <span className="text-[11px] font-bold text-[#dbeafe]">
                      কাউন্টার সিট ও মাল বুকিং
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-[#eff6ff] dark:bg-[#0b162c] text-[#1e3a8a] dark:text-[#93c5fd] border-b border-slate-300 dark:border-[#1e3358]">
                          <th className="px-3 py-2 text-left font-extrabold border-r border-slate-200 dark:border-[#1e3358]">
                            বিবরণ
                          </th>
                          <th className="px-2.5 py-2 text-center font-extrabold border-r border-slate-200 dark:border-[#1e3358] w-24 whitespace-nowrap">
                            আসন সংখ্যা
                          </th>
                          <th className="px-3 py-2 text-right font-extrabold w-28">টাকা</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-[#1e3358]">
                        {downDepositData.lines.map((line) => (
                          <tr
                            key={line.key}
                            className={
                              line.isCargo
                                ? 'bg-[#f8fafc] dark:bg-[#0b162c]/80 font-bold'
                                : 'hover:bg-slate-50/70 dark:hover:bg-[#132544]'
                            }
                          >
                            <td className="px-3 py-1.5 font-semibold text-slate-800 dark:text-slate-100 border-r border-slate-200 dark:border-[#1e3358]">
                              {line.label}
                            </td>
                            <td className="px-2.5 py-1.5 text-center font-mono tabular-nums font-bold text-slate-700 dark:text-slate-200 border-r border-slate-200 dark:border-[#1e3358]">
                              {line.isCargo
                                ? '—'
                                : line.seatsCount > 0
                                ? toBengaliDigits(line.seatsCount)
                                : '—'}
                            </td>
                            <td className="px-3 py-1.5 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                              {line.amount > 0 ? formatTaka(line.amount) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="bg-[#1d4ed8] text-white px-3 py-2 grid grid-cols-[1fr_6rem_7rem] items-center font-black text-xs">
                  <span>মোট জমা :</span>
                  <span className="text-center font-mono tabular-nums">
                    {toBengaliDigits(downDepositData.totalSeats)}
                  </span>
                  <span className="text-right font-mono tabular-nums">
                    {formatTaka(liveDownCollection)}
                  </span>
                </div>
              </div>

              {/* RIGHT SIDE: খরচের বিবরণ (Down Expenses + Vehicle Rent UP+DOWN) */}
              <div className="flex flex-col justify-between min-w-0">
                <div>
                  <div className="bg-[#1d4ed8] text-white px-3.5 py-2 flex items-center justify-between gap-2">
                    <span className="text-xs font-black tracking-wide">খরচের বিবরণ (ডান পাশ)</span>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => handleAddTripCustomRow('DOWN')}
                        className="px-2 py-0.5 rounded vms-bevel-btn vms-glow-cyan text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="w-3 h-3 text-[#0284c7] dark:text-[#00f0ff]" />
                        <span className="vms-neon-label">অতিরিক্ত খাত</span>
                      </button>
                    )}
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-[#eff6ff] dark:bg-[#0b162c] text-[#1e3a8a] dark:text-[#93c5fd] border-b border-slate-300 dark:border-[#1e3358]">
                          <th className="px-3 py-2 text-left font-extrabold border-r border-slate-200 dark:border-[#1e3358]">
                            বিবরণ
                          </th>
                          <th className="px-2 py-2 text-center font-extrabold border-r border-slate-200 dark:border-[#1e3358] w-24 whitespace-nowrap">
                            ক্রমিক / লক
                          </th>
                          <th className="px-3 py-2 text-right font-extrabold w-32">টাকা</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-[#1e3358]">
                        {activeCategories.map((cat, idx) => {
                          const isLocked = lockedDownKeys.includes(cat.id);
                          return (
                            <tr key={cat.id} className="hover:bg-slate-50/70 dark:hover:bg-[#132544]">
                              <td className="px-3 py-1.5 font-semibold text-slate-800 dark:text-slate-100 border-r border-slate-200 dark:border-[#1e3358]">
                                {cat.label}
                              </td>
                              <td className="px-2 py-1 text-center border-r border-slate-200 dark:border-[#1e3358]">
                                <div className="inline-flex items-center justify-center gap-1.5">
                                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                    {toBengaliDigits(idx + 1)}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => toggleCategoryLock('DOWN', cat.id)}
                                    disabled={!canEdit}
                                    className={`p-1 rounded border cursor-pointer disabled:opacity-50 ${
                                      isLocked
                                        ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300'
                                        : 'bg-white dark:bg-[#0b162c] border-slate-200 dark:border-[#1e3358] text-slate-400 hover:text-slate-700'
                                    }`}
                                    title={
                                      isLocked
                                        ? 'লকড (শুধু সিস্টেম এডমিন আনলক করতে পারবেন)'
                                        : 'লক করুন'
                                    }
                                  >
                                    {isLocked ? (
                                      <Lock className="w-3 h-3" />
                                    ) : (
                                      <Unlock className="w-3 h-3" />
                                    )}
                                  </button>
                                </div>
                              </td>
                              <td className="px-2 py-1 text-right">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={downValues[cat.id] || ''}
                                  readOnly={!canEdit || isLocked}
                                  onChange={(e) => {
                                    if (isLocked) return;
                                    setDownValues((prev) => ({
                                      ...prev,
                                      [cat.id]: e.target.value,
                                    }));
                                  }}
                                  placeholder="০"
                                  className={`w-full px-2 py-1 border rounded text-xs font-bold text-right font-mono tabular-nums outline-none ${
                                    isLocked
                                      ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-300 dark:border-amber-700 text-slate-800 dark:text-amber-200 cursor-not-allowed'
                                      : 'bg-[#f8fafc] dark:bg-[#0b162c] border-slate-300 dark:border-[#1e3358] text-slate-900 dark:text-white focus:ring-2 focus:ring-[#1d4ed8]'
                                  }`}
                                />
                              </td>
                            </tr>
                          );
                        })}

                        {downCustomRows.map((row, idx) => (
                          <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-[#132544]">
                            <td className="px-2 py-1 border-r border-slate-200 dark:border-[#1e3358]">
                              <input
                                type="text"
                                value={row.title}
                                readOnly={!canEdit || row.isLocked}
                                onChange={(e) =>
                                  setDownCustomRows((prev) =>
                                    prev.map((x) =>
                                      x.id === row.id ? { ...x, title: e.target.value } : x
                                    )
                                  )
                                }
                                placeholder="অতিরিক্ত খরচের নাম"
                                className={`w-full px-2 py-1 border rounded text-xs font-semibold outline-none ${
                                  row.isLocked
                                    ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-300 dark:border-amber-700 cursor-not-allowed'
                                    : 'bg-[#f8fafc] dark:bg-[#0b162c] border-slate-300 dark:border-[#1e3358]'
                                }`}
                              />
                            </td>
                            <td className="px-2 py-1 text-center border-r border-slate-200 dark:border-[#1e3358]">
                              <div className="inline-flex items-center justify-center gap-1">
                                <span className="font-mono text-[11px] text-slate-500">
                                  {toBengaliDigits(activeCategories.length + idx + 1)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => toggleCustomLock('DOWN', row.id)}
                                  disabled={!canEdit}
                                  className={`p-1 rounded border cursor-pointer ${
                                    row.isLocked
                                      ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-700'
                                      : 'bg-white dark:bg-[#0b162c] border-slate-200 dark:border-[#1e3358] text-slate-400'
                                  }`}
                                >
                                  {row.isLocked ? (
                                    <Lock className="w-3 h-3" />
                                  ) : (
                                    <Unlock className="w-3 h-3" />
                                  )}
                                </button>
                                {canEdit && !row.isLocked && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDownCustomRows((prev) =>
                                        prev.filter((x) => x.id !== row.id)
                                      )
                                    }
                                    className="p-1 rounded border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-rose-600 cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            </td>
                            <td className="px-2 py-1 text-right">
                              <input
                                type="text"
                                inputMode="decimal"
                                value={row.amount}
                                readOnly={!canEdit || row.isLocked}
                                onChange={(e) =>
                                  setDownCustomRows((prev) =>
                                    prev.map((x) =>
                                      x.id === row.id ? { ...x, amount: e.target.value } : x
                                    )
                                  )
                                }
                                placeholder="০"
                                className={`w-full px-2 py-1 border rounded text-xs font-bold text-right font-mono tabular-nums outline-none ${
                                  row.isLocked
                                    ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-300 dark:border-amber-700 cursor-not-allowed'
                                    : 'bg-[#f8fafc] dark:bg-[#0b162c] border-slate-300 dark:border-[#1e3358]'
                                }`}
                              />
                            </td>
                          </tr>
                        ))}

                        {canEdit && (
                          <tr>
                            <td colSpan={3} className="px-2 py-1.5 bg-[#f8fafc] dark:bg-[#0b162c]/50">
                              <button
                                type="button"
                                onClick={() => handleAddTripCustomRow('DOWN')}
                                className="w-full py-1 rounded-lg border border-dashed border-emerald-600/50 text-emerald-700 dark:text-[#00ff88] hover:bg-emerald-50 dark:hover:bg-[#132544] text-[11px] font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>ডাউন ট্রিপে সরাসরি নতুন খরচ যোগ করুন</span>
                              </button>
                            </td>
                          </tr>
                        )}

                        {/* Auto Vehicle Rent (UP+DOWN) Deduction */}
                        <tr className="bg-[#f8fafc] dark:bg-[#0b162c]/80 font-bold">
                          <td className="px-3 py-1.5 text-slate-800 dark:text-slate-100 border-r border-slate-200 dark:border-[#1e3358]">
                            <span className="inline-flex items-center gap-1.5">
                              <Banknote className="w-3.5 h-3.5 text-[#1d4ed8] shrink-0" />
                              <span>
                                গাড়ি ভাড়া (আপ {formatTaka(activeRow?.upVehicleRent || 0)} + ডাউন{' '}
                                {formatTaka(activeRow?.downVehicleRent || 0)})
                              </span>
                            </span>
                          </td>
                          <td className="px-2 py-1.5 text-center text-[11px] text-slate-500 border-r border-slate-200 dark:border-[#1e3358]">
                            অটো
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono tabular-nums text-slate-900 dark:text-white">
                            {formatTaka(liveVehicleRentTotal)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="bg-[#1d4ed8] text-white px-3.5 py-2 flex items-center justify-between font-black text-xs">
                  <span>
                    মোট খরচ : (খরচ {formatTaka(liveDownTotal)} + গাড়ি ভাড়া{' '}
                    {formatTaka(liveVehicleRentTotal)})
                  </span>
                  <span className="font-mono tabular-nums">
                    {formatTaka(liveDownTotal + liveVehicleRentTotal)}
                  </span>
                </div>
              </div>
            </div>

            {/* Part 2 Net Result Footer */}
            <div
              className={`px-4 py-2.5 border-t flex flex-wrap items-center justify-between gap-2 ${
                liveSettlement.downNetResult < 0
                  ? 'bg-rose-50 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                  : 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              }`}
            >
              <span className="text-xs font-extrabold">
                ডাউন ট্রিপ হিসাব: মোট জমা {formatTaka(liveDownCollection)} − মোট খরচ{' '}
                {formatTaka(liveDownTotal + liveVehicleRentTotal)} →{' '}
                {liveSettlement.downNetResult < 0
                  ? 'রেজাল্ট: দেনা (ডান পাশে অটো যাবে)'
                  : 'রেজাল্ট: জমা (বাম পাশে অটো যাবে)'}
              </span>
              <span className="text-sm font-black font-mono tabular-nums">
                {liveSettlement.downNetResult < 0 ? 'দেনা = ' : 'জমা = '}
                {formatTaka(Math.abs(liveSettlement.downNetResult))}
              </span>
            </div>
          </div>

          {/* PART 3: TWO-COLUMN OFFICE & EXTRA LEDGER */}
          <div className="bg-white dark:bg-[#0f1d36] rounded-xl border border-slate-200 dark:border-[#1e3358] overflow-hidden">
            <div className="px-3 py-2 bg-[#f8fafc] dark:bg-[#0b162c] border-b border-slate-200 dark:border-[#1e3358] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Scale className="w-4 h-4 text-[#1d4ed8] dark:text-[#00f0ff] shrink-0" />
                <span className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                  অংশ ৩: অফিস ও অতিরিক্ত খাতের হিসাব (ওয়েবিল চূড়ান্ত নিষ্পত্তি)
                </span>
              </div>
              <span className="text-[10.5px] text-slate-500 dark:text-slate-400">
                তালা আইকনে ক্লিক করে অপরিবর্তনীয় খাত লক করুন (আনলক কেবল সিস্টেম এডমিন)
              </span>
            </div>

            <div className="p-2.5 sm:p-4 grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4 items-stretch">
              {/* LEFT SIDE: জমা (CREDIT) */}
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-[#f8fafc] dark:bg-[#0b162c] flex flex-col justify-between overflow-hidden min-w-0">
                <div>
                  <div className="px-3 py-2 bg-emerald-50 dark:bg-emerald-950/35 border-b border-emerald-200 dark:border-emerald-900/60 flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-emerald-900 dark:text-emerald-300">
                      জমা (বাম পাশ)
                    </span>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => handleAddOfficeRow('credit')}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>খাত যোগ</span>
                      </button>
                    )}
                  </div>

                  <div className="p-2 sm:p-3 space-y-1.5 sm:space-y-2">
                    {/* Auto Credit Items */}
                    {liveSettlement.autoUpCredit > 0 && (
                      <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#0f1d36] border border-slate-200 dark:border-[#1e3358]">
                        <span className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate mr-2">
                          আপ ট্রিপ মোট জমা (অটো)
                        </span>
                        <span className="text-xs font-black font-mono tabular-nums text-emerald-700 dark:text-[#00ff88] shrink-0">
                          {formatTaka(liveSettlement.autoUpCredit)}
                        </span>
                      </div>
                    )}

                    {liveSettlement.autoDownCredit > 0 && (
                      <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#0f1d36] border border-slate-200 dark:border-[#1e3358]">
                        <span className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate mr-2">
                          ডাউন ট্রিপ মোট জমা (অটো)
                        </span>
                        <span className="text-xs font-black font-mono tabular-nums text-emerald-700 dark:text-[#00ff88] shrink-0">
                          {formatTaka(liveSettlement.autoDownCredit)}
                        </span>
                      </div>
                    )}

                    {/* Quick Preset & Manual Vehicle Rent Deposit Buttons for Left Side */}
                    {canEdit &&
                      (availableCreditPresets.length > 0 ||
                        (liveVehicleRentTotal > 0 && !hasManualVehicleRentCreditRow)) && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className="text-[10.5px] text-slate-500">দ্রুত যোগ:</span>
                        {liveVehicleRentTotal > 0 && !hasManualVehicleRentCreditRow && (
                          <button
                            type="button"
                            onClick={() =>
                              handleAddOfficeRow('credit', {
                                id: 'manual-vehicle-rent',
                                side: 'credit',
                                title: 'গাড়ি ভাড়া জমা (আপ+ডাউন)',
                                defaultAmount: liveVehicleRentTotal,
                                isLocked: false,
                                enabled: true,
                                order: 0,
                              })
                            }
                            className="px-2 py-0.5 rounded-md border border-blue-200 dark:border-blue-800 bg-white dark:bg-[#0f1d36] text-[10.5px] font-bold text-[#1d4ed8] dark:text-[#38bdf8] hover:bg-blue-50 cursor-pointer"
                            title="সুপারভাইজার অফিসে গাড়ি ভাড়া জমা দিলে ক্লিক করে ম্যানুয়ালি যুক্ত করুন"
                          >
                            + গাড়ি ভাড়া জমা ({formatTaka(liveVehicleRentTotal)})
                          </button>
                        )}
                        {availableCreditPresets.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => handleAddOfficeRow('credit', p)}
                            className="px-2 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-[#0f1d36] text-[10.5px] font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 cursor-pointer"
                          >
                            + {p.title}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Editable / Locked Credit Rows — Always Single Horizontal Line */}
                    {officeCreditRows.map((row) => (
                      <div
                        key={row.id}
                        className="flex items-center gap-1 sm:gap-1.5 min-w-0"
                      >
                        <input
                          type="text"
                          value={row.title}
                          readOnly={!canEdit || row.isLocked}
                          onChange={(e) =>
                            setOfficeCreditRows((prev) =>
                              prev.map((x) =>
                                x.id === row.id ? { ...x, title: e.target.value } : x
                              )
                            )
                          }
                          placeholder="অতিরিক্ত জমার খাত"
                          className={`flex-1 min-w-0 px-2 sm:px-2.5 py-1.5 border rounded-lg text-[11.5px] sm:text-xs font-bold outline-none ${
                            row.isLocked
                              ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-300 dark:border-amber-700 text-slate-800 dark:text-amber-200 cursor-not-allowed'
                              : 'bg-white dark:bg-[#0f1d36] border-slate-300 dark:border-[#1e3358] text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-600'
                          }`}
                        />
                        <input
                          type="text"
                          inputMode="decimal"
                          value={row.amount}
                          readOnly={!canEdit || row.isLocked}
                          onChange={(e) =>
                            setOfficeCreditRows((prev) =>
                              prev.map((x) =>
                                x.id === row.id ? { ...x, amount: e.target.value } : x
                              )
                            )
                          }
                          placeholder="০"
                          className={`w-[70px] sm:w-24 shrink-0 px-1.5 sm:px-2 py-1.5 border rounded-lg text-[11.5px] sm:text-xs font-bold text-right font-mono tabular-nums outline-none ${
                            row.isLocked
                              ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-300 dark:border-amber-700 text-slate-800 dark:text-amber-200 cursor-not-allowed'
                              : 'bg-white dark:bg-[#0f1d36] border-slate-300 dark:border-[#1e3358] text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-600'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => toggleOfficeRowLock('credit', row.id)}
                          disabled={!canEdit}
                          className={`w-7 h-7 sm:w-8 sm:h-8 inline-flex items-center justify-center rounded-lg border cursor-pointer shrink-0 disabled:opacity-50 ${
                            row.isLocked
                              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300'
                              : 'bg-white dark:bg-[#0f1d36] border-slate-200 dark:border-[#1e3358] text-slate-500 dark:text-slate-300'
                          }`}
                          title={row.isLocked ? 'লকড (শুধু সিস্টেম এডমিন)' : 'লক করুন'}
                        >
                          {row.isLocked ? (
                            <Lock className="w-3.5 h-3.5" />
                          ) : (
                            <Unlock className="w-3.5 h-3.5" />
                          )}
                        </button>
                        {canEdit && !row.isLocked && (
                          <button
                            type="button"
                            onClick={() => handleRemoveOfficeRow('credit', row.id)}
                            className="w-7 h-7 sm:w-8 sm:h-8 inline-flex items-center justify-center rounded-lg border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-[#ff3b5c] cursor-pointer shrink-0"
                            title="মুছুন"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="px-3 py-2 bg-emerald-50 dark:bg-emerald-950/35 border-t border-emerald-200 dark:border-emerald-900/60 flex items-center justify-between">
                  <span className="text-xs font-extrabold text-emerald-900 dark:text-emerald-300">
                    মোট জমা (বাম পাশ)
                  </span>
                  <span className="text-sm sm:text-base font-black font-mono tabular-nums text-emerald-700 dark:text-[#00ff88]">
                    {formatTaka(liveSettlement.finalCreditTotal)}
                  </span>
                </div>
              </div>

              {/* RIGHT SIDE: খরচ ও দেনা (DEBIT) */}
              <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-[#f8fafc] dark:bg-[#0b162c] flex flex-col justify-between overflow-hidden min-w-0">
                <div>
                  <div className="px-3 py-2 bg-rose-50 dark:bg-rose-950/35 border-b border-rose-200 dark:border-rose-900/60 flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-rose-900 dark:text-rose-300">
                      খরচ ও দেনা (ডান পাশ)
                    </span>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => handleAddOfficeRow('debit')}
                        className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>খাত যোগ</span>
                      </button>
                    )}
                  </div>

                  <div className="p-2 sm:p-3 space-y-1.5 sm:space-y-2">
                    {/* Auto Debit Items */}
                    {liveSettlement.autoUpDebit > 0 && (
                      <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#0f1d36] border border-slate-200 dark:border-[#1e3358]">
                        <span className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate mr-2">
                          আপ ট্রিপ দেনা (অটো)
                        </span>
                        <span className="text-xs font-black font-mono tabular-nums text-rose-600 dark:text-[#ff3b5c] shrink-0">
                          {formatTaka(liveSettlement.autoUpDebit)}
                        </span>
                      </div>
                    )}

                    {liveSettlement.autoDownDebit > 0 && (
                      <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#0f1d36] border border-slate-200 dark:border-[#1e3358]">
                        <span className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate mr-2">
                          ডাউন ট্রিপ দেনা (অটো)
                        </span>
                        <span className="text-xs font-black font-mono tabular-nums text-rose-600 dark:text-[#ff3b5c] shrink-0">
                          {formatTaka(liveSettlement.autoDownDebit)}
                        </span>
                      </div>
                    )}

                    {/* Quick Preset Buttons for Right Side */}
                    {canEdit && availableDebitPresets.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className="text-[10.5px] text-slate-500">দ্রুত যোগ:</span>
                        {availableDebitPresets.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => handleAddOfficeRow('debit', p)}
                            className="px-2 py-0.5 rounded-md border border-rose-200 dark:border-rose-800 bg-white dark:bg-[#0f1d36] text-[10.5px] font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-50 cursor-pointer"
                          >
                            + {p.title}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Editable / Locked Debit Rows — Always Single Horizontal Line */}
                    {officeDebitRows.map((row) => (
                      <div
                        key={row.id}
                        className="flex items-center gap-1 sm:gap-1.5 min-w-0"
                      >
                        <input
                          type="text"
                          value={row.title}
                          readOnly={!canEdit || row.isLocked}
                          onChange={(e) =>
                            setOfficeDebitRows((prev) =>
                              prev.map((x) =>
                                x.id === row.id ? { ...x, title: e.target.value } : x
                              )
                            )
                          }
                          placeholder="খাতের নাম (ব্যাংক / গুলিস্থান)"
                          className={`flex-1 min-w-0 px-2 sm:px-2.5 py-1.5 border rounded-lg text-[11.5px] sm:text-xs font-bold outline-none ${
                            row.isLocked
                              ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-300 dark:border-amber-700 text-slate-800 dark:text-amber-200 cursor-not-allowed'
                              : 'bg-white dark:bg-[#0f1d36] border-slate-300 dark:border-[#1e3358] text-slate-900 dark:text-white focus:ring-2 focus:ring-rose-600'
                          }`}
                        />
                        <input
                          type="text"
                          inputMode="decimal"
                          value={row.amount}
                          readOnly={!canEdit || row.isLocked}
                          onChange={(e) =>
                            setOfficeDebitRows((prev) =>
                              prev.map((x) =>
                                x.id === row.id ? { ...x, amount: e.target.value } : x
                              )
                            )
                          }
                          placeholder="০"
                          className={`w-[70px] sm:w-24 shrink-0 px-1.5 sm:px-2 py-1.5 border rounded-lg text-[11.5px] sm:text-xs font-bold text-right font-mono tabular-nums outline-none ${
                            row.isLocked
                              ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-300 dark:border-amber-700 text-slate-800 dark:text-amber-200 cursor-not-allowed'
                              : 'bg-white dark:bg-[#0f1d36] border-slate-300 dark:border-[#1e3358] text-slate-900 dark:text-white focus:ring-2 focus:ring-rose-600'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => toggleOfficeRowLock('debit', row.id)}
                          disabled={!canEdit}
                          className={`w-7 h-7 sm:w-8 sm:h-8 inline-flex items-center justify-center rounded-lg border cursor-pointer shrink-0 disabled:opacity-50 ${
                            row.isLocked
                              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300'
                              : 'bg-white dark:bg-[#0f1d36] border-slate-200 dark:border-[#1e3358] text-slate-500 dark:text-slate-300'
                          }`}
                          title={row.isLocked ? 'লকড (শুধু সিস্টেম এডমিন)' : 'লক করুন'}
                        >
                          {row.isLocked ? (
                            <Lock className="w-3.5 h-3.5" />
                          ) : (
                            <Unlock className="w-3.5 h-3.5" />
                          )}
                        </button>
                        {canEdit && !row.isLocked && (
                          <button
                            type="button"
                            onClick={() => handleRemoveOfficeRow('debit', row.id)}
                            className="w-7 h-7 sm:w-8 sm:h-8 inline-flex items-center justify-center rounded-lg border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-[#ff3b5c] cursor-pointer shrink-0"
                            title="মুছুন"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="px-3 py-2 bg-rose-50 dark:bg-rose-950/35 border-t border-rose-200 dark:border-rose-900/60 flex items-center justify-between">
                  <span className="text-xs font-extrabold text-rose-900 dark:text-rose-300">
                    মোট খরচ ও দেনা (ডান পাশ)
                  </span>
                  <span className="text-sm sm:text-base font-black font-mono tabular-nums text-rose-600 dark:text-[#ff3b5c]">
                    {formatTaka(liveSettlement.finalDebitTotal)}
                  </span>
                </div>
              </div>
            </div>

            {/* Final Net Settlement Banner & Save Action */}
            <div className="px-4 pb-4 space-y-3">
              <div
                className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 ${
                  liveSettlement.finalDirection === 'OFFICE_PAY'
                    ? 'bg-rose-50 dark:bg-rose-950/35 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                    : liveSettlement.finalDirection === 'SUPERVISOR_DEPOSIT'
                    ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                    : 'bg-slate-50 dark:bg-[#0b162c] border-slate-300 dark:border-[#1e3358] text-slate-800 dark:text-slate-200'
                }`}
              >
                <div className="space-y-0.5">
                  <div className="text-xs font-bold">
                    চূড়ান্ত ওয়েবিল ফলাফল (মোট জমা {formatTaka(liveSettlement.finalCreditTotal)} vs মোট খরচ{' '}
                    {formatTaka(liveSettlement.finalDebitTotal)})
                  </div>
                  <div className="text-sm sm:text-base font-black">
                    {liveSettlement.finalDirection === 'OFFICE_PAY'
                      ? `মোট দেনা = ${formatTaka(liveSettlement.finalNetAmount)} (অফিস প্রদান করুন)`
                      : liveSettlement.finalDirection === 'SUPERVISOR_DEPOSIT'
                      ? `মোট জমা = ${formatTaka(liveSettlement.finalNetAmount)} (সুপারভাইজার জমা দিন)`
                      : 'হিসাব সমান (কোনো দেনা-পাওনা বাকি নেই)'}
                  </div>
                </div>

                {canEdit && (
                  <button
                    type="submit"
                    disabled={saving}
                    className="min-h-[40px] px-5 py-2 bg-[#1d4ed8] hover:bg-[#1e40af] text-white text-xs font-extrabold rounded-xl inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Save className="w-4 h-4" />
                    <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'ওয়েবিল ও হিসাব সংরক্ষণ করুন'}</span>
                  </button>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  মন্তব্য / নোট (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  value={notes}
                  readOnly={!canEdit}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="ওয়েবিল বা ভাউচার সংক্রান্ত কোনো নোট থাকলে লিখুন..."
                  className="w-full px-3 py-2 bg-[#f8fafc] dark:bg-[#0b162c] border border-slate-300 dark:border-[#1e3358] rounded-xl text-xs font-semibold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                />
              </div>
            </div>
          </div>
        </form>
      )}

      {/* Printable / PDF White-Paper Waybill Legal Portrait Sheet */}
      <div className="hidden print:block" aria-hidden="true">
        <div id="printable-waybill-accounting-sheet" className="wb-sheet">
          {/* Top Company Banner */}
          <div className="wb-banner">
            <div className="wb-banner-title-row">
              <img
                src={activeCompanyLogoUrl}
                crossOrigin="anonymous"
                alt={companyName}
                className="wb-company-logo"
              />
              <div className="wb-company-title">{companyName}</div>
            </div>
            <div className="wb-route-subtitle">
              {activeRow?.routeLabel || '৩-অংশ ওয়েবিল ও অফিস হিসাব নিষ্পত্তি'}
            </div>
            <div className="wb-meta-row">
              <span className="wb-meta-red">গাড়ি নং: {selectedVehicleRegNo || '—'}</span>
              <span className="wb-meta-green">তারিখ: {formatBengaliDate(date)}</span>
              <span className="wb-meta-blue">সুপারভাইজার: {selectedSupervisor || '—'}</span>
              <span className="wb-meta-slate">ড্রাইভার: {activeRow?.driver || '—'}</span>
            </div>
            <div
              className="wb-meta-row"
              style={{
                marginTop: '4px',
                padding: '3px 10px 7px 10px',
                justifyContent: 'center',
                fontSize: '12px',
              }}
            >
              <span className="wb-meta-blue">
                চেকার ইনফো — আপ: {upCheckerText} &nbsp;|&nbsp; ডাউন: {downCheckerText}
              </span>
            </div>
          </div>

          {/* UPPER SPLIT: LEFT = ১ম অংশ (আপ ট্রিপ) | RIGHT = ২য় অংশ (ডাউন ট্রিপ) */}
          <div className="wb-parts-split">
            {/* ১ম অংশ: আপ ট্রিপ ওয়েবিল */}
            <div className="wb-part-box">
              <div className="wb-part-body">
                <div className="wb-part-header">
                  <div className="wb-part-title-row">
                    <span>১ম অংশ: আপ ট্রিপ ওয়েবিল</span>
                    <span>{activeRow?.upTrip?.tripNo || 'আপ ট্রিপ'}</span>
                  </div>
                  <div className="wb-part-sub-row">
                    <span>
                      রুট: {activeRow?.upTrip?.routeName || activeRow?.routeLabel || '—'}
                    </span>
                    <span>
                      ছাড়ার সময়:{' '}
                      {activeRow?.upTrip?.departureTime
                        ? formatTime12Hour(activeRow.upTrip.departureTime)
                        : '—'}
                    </span>
                  </div>
                  <div className="wb-part-sub-row">
                    <span>সুপারভাইজার: {activeRow?.upTrip?.supervisor || selectedSupervisor || '—'}</span>
                    <span>চেকার: {upCheckerText}</span>
                  </div>
                </div>

                {/* Inner Left (জমা) & Right (খরচ) */}
                <div className="wb-inner-split">
                  {/* বাম: জমার বিবরণ */}
                  <div className="wb-sub-col-left">
                    <div>
                      <div className="wb-sub-title">জমার বিবরণ</div>
                      <table className="wb-mini-table">
                        <colgroup>
                          <col style={{ width: '52%' }} />
                          <col style={{ width: '18%' }} />
                          <col style={{ width: '30%' }} />
                        </colgroup>
                        <thead>
                          <tr>
                            <th style={{ textAlign: 'left' }}>বিবরণ</th>
                            <th style={{ textAlign: 'center' }}>আসন</th>
                            <th style={{ textAlign: 'right' }}>টাকা</th>
                          </tr>
                        </thead>
                        <tbody>
                          {upDepositData.lines.map((line) => (
                            <tr
                              key={line.key}
                              className={line.isCargo ? 'wb-row-alt' : undefined}
                            >
                              <td>{line.label}</td>
                              <td className="wb-ctr">
                                {line.isCargo
                                  ? '—'
                                  : line.seatsCount > 0
                                  ? toBengaliDigits(line.seatsCount)
                                  : ''}
                              </td>
                              <td className="wb-num">
                                {line.amount > 0 ? formatTaka(line.amount) : ''}
                              </td>
                            </tr>
                          ))}
                          {Array.from({
                            length: Math.max(0, maxPartRows - upDepositData.lines.length),
                          }).map((_, emptyIdx) => (
                            <tr key={`up-dep-pad-${emptyIdx}`}>
                              <td>&nbsp;</td>
                              <td className="wb-ctr" />
                              <td className="wb-num" />
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="wb-sub-footer">
                      <span>মোট জমা: ({toBengaliDigits(upDepositData.totalSeats)} সিট)</span>
                      <span className="wb-num">{formatTaka(liveUpCollection)}</span>
                    </div>
                  </div>

                  {/* ডান: খরচের বিবরণ */}
                  <div className="wb-sub-col-right">
                    <div>
                      <div className="wb-sub-title">খরচের বিবরণ</div>
                      <table className="wb-mini-table">
                        <colgroup>
                          <col style={{ width: '53%' }} />
                          <col style={{ width: '14%' }} />
                          <col style={{ width: '33%' }} />
                        </colgroup>
                        <thead>
                          <tr>
                            <th style={{ textAlign: 'left' }}>বিবরণ</th>
                            <th style={{ textAlign: 'center' }}>নং</th>
                            <th style={{ textAlign: 'right' }}>টাকা</th>
                          </tr>
                        </thead>
                        <tbody>
                          {activeCategories.map((cat, idx) => {
                            const val = parseMoneyInput(upValues[cat.id] || '0');
                            return (
                              <tr key={cat.id}>
                                <td>
                                  {cat.label}
                                  {lockedUpKeys.includes(cat.id) ? ' (লক)' : ''}
                                </td>
                                <td className="wb-ctr">{toBengaliDigits(idx + 1)}</td>
                                <td className="wb-num">{val > 0 ? formatTaka(val) : ''}</td>
                              </tr>
                            );
                          })}
                          {liveUpCustomItems.map((c, idx) => (
                            <tr key={c.id}>
                              <td>
                                {c.title}
                                {c.isLocked ? ' (লক)' : ''}
                              </td>
                              <td className="wb-ctr">
                                {toBengaliDigits(activeCategories.length + idx + 1)}
                              </td>
                              <td className="wb-num">
                                {c.amount > 0 ? formatTaka(c.amount) : ''}
                              </td>
                            </tr>
                          ))}
                          <tr className="wb-row-alt">
                            <td>ফুয়েল খরচ (প্রদানকৃত)</td>
                            <td className="wb-ctr">অটো</td>
                            <td className="wb-num">{formatTaka(liveFuelPaid)}</td>
                          </tr>
                          {Array.from({
                            length: Math.max(0, maxPartRows - upExpRowCount),
                          }).map((_, emptyIdx) => (
                            <tr key={`up-exp-pad-${emptyIdx}`}>
                              <td>&nbsp;</td>
                              <td className="wb-ctr" />
                              <td className="wb-num" />
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="wb-sub-footer">
                      <span>মোট খরচ:</span>
                      <span className="wb-num">{formatTaka(liveUpTotal + liveFuelPaid)}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div
                className={`wb-part-result ${
                  liveSettlement.upNetResult < 0 ? 'is-debit' : 'is-credit'
                }`}
              >
                <span>আপ রেজাল্ট (জমা − খরচ):</span>
                <span className="wb-num">
                  {liveSettlement.upNetResult < 0 ? 'দেনা = ' : 'জমা = '}
                  {formatTaka(Math.abs(liveSettlement.upNetResult))}
                </span>
              </div>
            </div>

            {/* ২য় অংশ: ডাউন ট্রিপ ওয়েবিল */}
            <div className="wb-part-box">
              <div className="wb-part-body">
                <div className="wb-part-header">
                  <div className="wb-part-title-row">
                    <span>২য় অংশ: ডাউন ট্রিপ ওয়েবিল</span>
                    <span>{activeRow?.downTrip?.tripNo || 'ডাউন ট্রিপ'}</span>
                  </div>
                  <div className="wb-part-sub-row">
                    <span>
                      রুট: {activeRow?.downTrip?.routeName || activeRow?.routeLabel || '—'}
                    </span>
                    <span>
                      ছাড়ার সময়:{' '}
                      {activeRow?.downTrip?.departureTime
                        ? formatTime12Hour(activeRow.downTrip.departureTime)
                        : '—'}
                    </span>
                  </div>
                  <div className="wb-part-sub-row">
                    <span>
                      সুপারভাইজার: {activeRow?.downTrip?.supervisor || selectedSupervisor || '—'}
                    </span>
                    <span>চেকার: {downCheckerText}</span>
                  </div>
                </div>

                {/* Inner Left (জমা) & Right (খরচ) */}
                <div className="wb-inner-split">
                  {/* বাম: জমার বিবরণ */}
                  <div className="wb-sub-col-left">
                    <div>
                      <div className="wb-sub-title">জমার বিবরণ</div>
                      <table className="wb-mini-table">
                        <colgroup>
                          <col style={{ width: '52%' }} />
                          <col style={{ width: '18%' }} />
                          <col style={{ width: '30%' }} />
                        </colgroup>
                        <thead>
                          <tr>
                            <th style={{ textAlign: 'left' }}>বিবরণ</th>
                            <th style={{ textAlign: 'center' }}>আসন</th>
                            <th style={{ textAlign: 'right' }}>টাকা</th>
                          </tr>
                        </thead>
                        <tbody>
                          {downDepositData.lines.map((line) => (
                            <tr
                              key={line.key}
                              className={line.isCargo ? 'wb-row-alt' : undefined}
                            >
                              <td>{line.label}</td>
                              <td className="wb-ctr">
                                {line.isCargo
                                  ? '—'
                                  : line.seatsCount > 0
                                  ? toBengaliDigits(line.seatsCount)
                                  : ''}
                              </td>
                              <td className="wb-num">
                                {line.amount > 0 ? formatTaka(line.amount) : ''}
                              </td>
                            </tr>
                          ))}
                          {Array.from({
                            length: Math.max(0, maxPartRows - downDepositData.lines.length),
                          }).map((_, emptyIdx) => (
                            <tr key={`down-dep-pad-${emptyIdx}`}>
                              <td>&nbsp;</td>
                              <td className="wb-ctr" />
                              <td className="wb-num" />
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="wb-sub-footer">
                      <span>মোট জমা: ({toBengaliDigits(downDepositData.totalSeats)} সিট)</span>
                      <span className="wb-num">{formatTaka(liveDownCollection)}</span>
                    </div>
                  </div>

                  {/* ডান: খরচের বিবরণ */}
                  <div className="wb-sub-col-right">
                    <div>
                      <div className="wb-sub-title">খরচের বিবরণ</div>
                      <table className="wb-mini-table">
                        <colgroup>
                          <col style={{ width: '53%' }} />
                          <col style={{ width: '14%' }} />
                          <col style={{ width: '33%' }} />
                        </colgroup>
                        <thead>
                          <tr>
                            <th style={{ textAlign: 'left' }}>বিবরণ</th>
                            <th style={{ textAlign: 'center' }}>নং</th>
                            <th style={{ textAlign: 'right' }}>টাকা</th>
                          </tr>
                        </thead>
                        <tbody>
                          {activeCategories.map((cat, idx) => {
                            const val = parseMoneyInput(downValues[cat.id] || '0');
                            return (
                              <tr key={cat.id}>
                                <td>
                                  {cat.label}
                                  {lockedDownKeys.includes(cat.id) ? ' (লক)' : ''}
                                </td>
                                <td className="wb-ctr">{toBengaliDigits(idx + 1)}</td>
                                <td className="wb-num">{val > 0 ? formatTaka(val) : ''}</td>
                              </tr>
                            );
                          })}
                          {liveDownCustomItems.map((c, idx) => (
                            <tr key={c.id}>
                              <td>
                                {c.title}
                                {c.isLocked ? ' (লক)' : ''}
                              </td>
                              <td className="wb-ctr">
                                {toBengaliDigits(activeCategories.length + idx + 1)}
                              </td>
                              <td className="wb-num">
                                {c.amount > 0 ? formatTaka(c.amount) : ''}
                              </td>
                            </tr>
                          ))}
                          <tr className="wb-row-alt">
                            <td>গাড়ি ভাড়া (আপ+ডাউন)</td>
                            <td className="wb-ctr">অটো</td>
                            <td className="wb-num">{formatTaka(liveVehicleRentTotal)}</td>
                          </tr>
                          {Array.from({
                            length: Math.max(0, maxPartRows - downExpRowCount),
                          }).map((_, emptyIdx) => (
                            <tr key={`down-exp-pad-${emptyIdx}`}>
                              <td>&nbsp;</td>
                              <td className="wb-ctr" />
                              <td className="wb-num" />
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="wb-sub-footer">
                      <span>মোট খরচ:</span>
                      <span className="wb-num">
                        {formatTaka(liveDownTotal + liveVehicleRentTotal)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div
                className={`wb-part-result ${
                  liveSettlement.downNetResult < 0 ? 'is-debit' : 'is-credit'
                }`}
              >
                <span>ডাউন রেজাল্ট (জমা − খরচ):</span>
                <span className="wb-num">
                  {liveSettlement.downNetResult < 0 ? 'দেনা = ' : 'জমা = '}
                  {formatTaka(Math.abs(liveSettlement.downNetResult))}
                </span>
              </div>
            </div>
          </div>

          {/* BOTTOM SECTION: ৩য় অংশ — অফিস ও অতিরিক্ত খাতের হিসাব */}
          <div className="wb-part3-box">
            <div className="wb-part3-header">
              ৩য় অংশ: অফিস ও অতিরিক্ত খাতের হিসাব (ওয়েবিল চূড়ান্ত নিষ্পত্তি)
            </div>

            <div className="wb-part3-split">
              {/* Left: জমা (বাম পাশ) */}
              <div className="wb-part3-col wb-part3-col-left">
                <div>
                  <div className="wb-part3-col-head-credit">জমা (বাম পাশ)</div>
                  <table className="wb-mini-table">
                    <colgroup>
                      <col style={{ width: '68%' }} />
                      <col style={{ width: '32%' }} />
                    </colgroup>
                    <thead>
                      <tr>
                        <th style={{ textAlign: 'left' }}>বিবরণ</th>
                        <th style={{ textAlign: 'right' }}>টাকা</th>
                      </tr>
                    </thead>
                    <tbody>
                      {liveSettlement.autoUpCredit > 0 && (
                        <tr>
                          <td>আপ ট্রিপ জমা (অটো)</td>
                          <td className="wb-num">{formatTaka(liveSettlement.autoUpCredit)}</td>
                        </tr>
                      )}
                      {liveSettlement.autoDownCredit > 0 && (
                        <tr>
                          <td>ডাউন ট্রিপ জমা (অটো)</td>
                          <td className="wb-num">{formatTaka(liveSettlement.autoDownCredit)}</td>
                        </tr>
                      )}
                      {liveOfficeCreditItems.map((c) => (
                        <tr key={c.id}>
                          <td>
                            {c.title}
                            {c.isLocked ? ' (লকড)' : ''}
                          </td>
                          <td className="wb-num">
                            {c.amount > 0 ? formatTaka(c.amount) : '৳ ০'}
                          </td>
                        </tr>
                      ))}
                      {Array.from({
                        length: Math.max(0, maxPart3Rows - part3LeftCount),
                      }).map((_, emptyIdx) => (
                        <tr key={`p3-left-pad-${emptyIdx}`}>
                          <td>&nbsp;</td>
                          <td className="wb-num" />
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="wb-sub-footer">
                  <span>মোট জমা (বাম পাশ):</span>
                  <span className="wb-num">{formatTaka(liveSettlement.finalCreditTotal)}</span>
                </div>
              </div>

              {/* Right: খরচ ও দেনা (ডান পাশ) */}
              <div className="wb-part3-col">
                <div>
                  <div className="wb-part3-col-head-debit">খরচ ও দেনা (ডান পাশ)</div>
                  <table className="wb-mini-table">
                    <colgroup>
                      <col style={{ width: '68%' }} />
                      <col style={{ width: '32%' }} />
                    </colgroup>
                    <thead>
                      <tr>
                        <th style={{ textAlign: 'left' }}>বিবরণ</th>
                        <th style={{ textAlign: 'right' }}>টাকা</th>
                      </tr>
                    </thead>
                    <tbody>
                      {liveSettlement.autoUpDebit > 0 && (
                        <tr>
                          <td>আপ ট্রিপ দেনা (অটো)</td>
                          <td className="wb-num">{formatTaka(liveSettlement.autoUpDebit)}</td>
                        </tr>
                      )}
                      {liveSettlement.autoDownDebit > 0 && (
                        <tr>
                          <td>ডাউন ট্রিপ দেনা (অটো)</td>
                          <td className="wb-num">{formatTaka(liveSettlement.autoDownDebit)}</td>
                        </tr>
                      )}
                      {liveOfficeDebitItems.map((c) => (
                        <tr key={c.id}>
                          <td>
                            {c.title}
                            {c.isLocked ? ' (লকড)' : ''}
                          </td>
                          <td className="wb-num">
                            {c.amount > 0 ? formatTaka(c.amount) : '৳ ০'}
                          </td>
                        </tr>
                      ))}
                      {Array.from({
                        length: Math.max(0, maxPart3Rows - part3RightCount),
                      }).map((_, emptyIdx) => (
                        <tr key={`p3-right-pad-${emptyIdx}`}>
                          <td>&nbsp;</td>
                          <td className="wb-num" />
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="wb-sub-footer">
                  <span>মোট খরচ ও দেনা (ডান পাশ):</span>
                  <span className="wb-num">{formatTaka(liveSettlement.finalDebitTotal)}</span>
                </div>
              </div>
            </div>

            <div
              className={`wb-settlement-bar ${
                liveSettlement.finalDirection === 'OFFICE_PAY'
                  ? 'is-debit'
                  : liveSettlement.finalDirection === 'SUPERVISOR_DEPOSIT'
                  ? 'is-credit'
                  : 'is-settled'
              }`}
            >
              <span>চূড়ান্ত ওয়েবিল হিসাব নিষ্পত্তি:</span>
              <span className="wb-num">
                {liveSettlement.finalDirection === 'OFFICE_PAY'
                  ? `মোট দেনা = ${formatTaka(liveSettlement.finalNetAmount)} (অফিস প্রদান করুন)`
                  : liveSettlement.finalDirection === 'SUPERVISOR_DEPOSIT'
                  ? `মোট জমা = ${formatTaka(liveSettlement.finalNetAmount)} (সুপারভাইজার জমা দিন)`
                  : 'হিসাব সমান (৳ ০)'}
              </span>
            </div>
          </div>

          {notes && <div className="wb-notes">নোট: {notes}</div>}

          <div className="wb-sigs">
            <div className="wb-sig-item">সুপারভাইজার স্বাক্ষর</div>
            <div className="wb-sig-item">ক্যাশিয়ার / হিসাবরক্ষক</div>
            <div className="wb-sig-item">ম্যানেজার / কর্তৃপক্ষ</div>
          </div>
        </div>
      </div>

      {/* Category & Preset Modals */}
      <ExpenseCategoryManagerModal
        isOpen={showCatManager}
        onClose={() => setShowCatManager(false)}
        initialCategories={categories}
        onSaved={(nextCats) => {
          const norm = normalizeTripExpenseCategories(nextCats);
          setCategories(norm);
          if (!editingExpenseId) {
            const enabledCats = norm.filter((c) => c.enabled);
            setUpValues((prev) => {
              const copy = { ...prev };
              for (const cat of enabledCats) {
                const upAmt = Math.max(0, Number(cat.defaultUpAmount) || 0);
                if (cat.isUpLocked || (!copy[cat.id] && upAmt > 0)) {
                  copy[cat.id] = upAmt > 0 ? String(upAmt) : '0';
                }
              }
              return copy;
            });
            setDownValues((prev) => {
              const copy = { ...prev };
              for (const cat of enabledCats) {
                const downAmt = Math.max(0, Number(cat.defaultDownAmount) || 0);
                if (cat.isDownLocked || (!copy[cat.id] && downAmt > 0)) {
                  copy[cat.id] = downAmt > 0 ? String(downAmt) : '0';
                }
              }
              return copy;
            });
            setLockedUpKeys(enabledCats.filter((c) => c.isUpLocked).map((c) => c.id));
            setLockedDownKeys(enabledCats.filter((c) => c.isDownLocked).map((c) => c.id));
          }
          setSuccessMsg('ট্রিপ খরচের খাত ফ্যাক্টরী তালিকা আপডেট করা হয়েছে!');
        }}
      />

      <WaybillPresetManagerModal
        isOpen={showPresetManager}
        onClose={() => setShowPresetManager(false)}
        initialPresets={presets}
        canManagePresets={isMasterAdminLockControl}
        onSaved={(nextPresets) => {
          setPresets(normalizeWaybillOfficePresets(nextPresets));
          setSuccessMsg('অফিস খাত প্রিসেট ও লক সেটিংস আপডেট করা হয়েছে!');
        }}
      />
    </div>
  );
};
