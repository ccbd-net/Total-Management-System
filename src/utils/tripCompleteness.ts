import type {
  Schedule,
  TripExpenseRecord,
  TripExpenseCategoryConfig,
  TripExpenseSplitValues,
  TripCustomExpenseItem,
  Reconciliation,
  WaybillOfficePresetItem,
  WaybillCustomEntry,
  WaybillSettlementSummary,
} from '../types/index.ts';
import { normalizeRegNo } from './whatsapp.ts';

export const DEFAULT_TRIP_EXPENSE_CATEGORIES: TripExpenseCategoryConfig[] = [
  {
    id: 'tollExpense',
    label: 'টোল ও ফেরি খরচ',
    legacyKey: 'tollExpense',
    defaultUpAmount: 0,
    defaultDownAmount: 0,
    isUpLocked: false,
    isDownLocked: false,
    enabled: true,
    order: 1,
  },
  {
    id: 'driverAllowance',
    label: 'ড্রাইভার খোরাকি / ভাতা',
    legacyKey: 'driverAllowance',
    defaultUpAmount: 0,
    defaultDownAmount: 0,
    isUpLocked: false,
    isDownLocked: false,
    enabled: true,
    order: 2,
  },
  {
    id: 'supervisorAllowance',
    label: 'সুপারভাইজার খোরাকি',
    legacyKey: 'supervisorAllowance',
    defaultUpAmount: 0,
    defaultDownAmount: 0,
    isUpLocked: false,
    isDownLocked: false,
    enabled: true,
    order: 3,
  },
  {
    id: 'helperAllowance',
    label: 'হেল্পার ভাতা',
    legacyKey: 'helperAllowance',
    defaultUpAmount: 0,
    defaultDownAmount: 0,
    isUpLocked: false,
    isDownLocked: false,
    enabled: true,
    order: 4,
  },
  {
    id: 'maintenanceExpense',
    label: 'মেরামত / ঘাট / রাস্তা',
    legacyKey: 'maintenanceExpense',
    defaultUpAmount: 0,
    defaultDownAmount: 0,
    isUpLocked: false,
    isDownLocked: false,
    enabled: true,
    order: 5,
  },
];

export function normalizeTripExpenseCategories(
  raw?: TripExpenseCategoryConfig[] | null
): TripExpenseCategoryConfig[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_TRIP_EXPENSE_CATEGORIES.map((c) => ({ ...c }));
  }

  const seenIds = new Set<string>();
  const cleaned: TripExpenseCategoryConfig[] = [];

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const id = String(item.id || `expcat-${i + 1}`).trim();
    const label = String(item.label || '').trim();
    if (!id || !label || seenIds.has(id)) continue;
    seenIds.add(id);

    const legacyKey =
      item.legacyKey === 'tollExpense' ||
      item.legacyKey === 'driverAllowance' ||
      item.legacyKey === 'supervisorAllowance' ||
      item.legacyKey === 'helperAllowance' ||
      item.legacyKey === 'maintenanceExpense'
        ? item.legacyKey
        : id === 'tollExpense' ||
          id === 'driverAllowance' ||
          id === 'supervisorAllowance' ||
          id === 'helperAllowance' ||
          id === 'maintenanceExpense'
        ? id
        : undefined;

    const rawUpAmt = Number(item.defaultUpAmount);
    const rawDownAmt = Number(item.defaultDownAmount);
    const defaultUpAmount =
      Number.isFinite(rawUpAmt) && rawUpAmt >= 0 ? Math.round(rawUpAmt * 100) / 100 : 0;
    const defaultDownAmount =
      Number.isFinite(rawDownAmt) && rawDownAmt >= 0 ? Math.round(rawDownAmt * 100) / 100 : 0;

    cleaned.push({
      id,
      label,
      legacyKey,
      defaultUpAmount,
      defaultDownAmount,
      isUpLocked: Boolean(item.isUpLocked),
      isDownLocked: Boolean(item.isDownLocked),
      enabled: item.enabled !== false,
      order: Number.isFinite(Number(item.order)) ? Number(item.order) : i + 1,
    });
  }

  if (cleaned.length === 0) {
    return DEFAULT_TRIP_EXPENSE_CATEGORIES.map((c) => ({ ...c }));
  }

  return cleaned.sort((a, b) => a.order - b.order).map((c, idx) => ({ ...c, order: idx + 1 }));
}

export function hasSplitExpenseData(expense?: Partial<TripExpenseRecord> | null): boolean {
  if (!expense) return false;
  return Boolean(
    expense.upExpenses !== undefined ||
      expense.downExpenses !== undefined ||
      expense.upCustomExpenses !== undefined ||
      expense.downCustomExpenses !== undefined
  );
}

function sumSplitMap(map?: TripExpenseSplitValues | null): number {
  if (!map || typeof map !== 'object') return 0;
  return Object.values(map).reduce((sum, val) => sum + Math.max(0, Number(val) || 0), 0);
}

function sumCustomItems(items?: TripCustomExpenseItem[] | null): number {
  if (!Array.isArray(items)) return 0;
  return items.reduce((sum, item) => sum + Math.max(0, Number(item?.amount) || 0), 0);
}

export function computeTripExpenseUpTotal(expense?: Partial<TripExpenseRecord> | null): number {
  if (!expense) return 0;
  if (hasSplitExpenseData(expense)) {
    const total = sumSplitMap(expense.upExpenses) + sumCustomItems(expense.upCustomExpenses);
    return Math.round(total * 100) / 100;
  }
  return 0;
}

export function computeTripExpenseDownTotal(expense?: Partial<TripExpenseRecord> | null): number {
  if (!expense) return 0;
  if (hasSplitExpenseData(expense)) {
    const total = sumSplitMap(expense.downExpenses) + sumCustomItems(expense.downCustomExpenses);
    return Math.round(total * 100) / 100;
  }
  return 0;
}

export function computeTripExpenseTotal(expense?: Partial<TripExpenseRecord> | null): number {
  if (!expense) return 0;
  if (hasSplitExpenseData(expense)) {
    return Math.round((computeTripExpenseUpTotal(expense) + computeTripExpenseDownTotal(expense)) * 100) / 100;
  }
  const fixed =
    Math.max(0, Number(expense.tollExpense) || 0) +
    Math.max(0, Number(expense.driverAllowance) || 0) +
    Math.max(0, Number(expense.supervisorAllowance) || 0) +
    Math.max(0, Number(expense.helperAllowance) || 0) +
    Math.max(0, Number(expense.maintenanceExpense) || 0);
  const custom = sumCustomItems(expense.customExpenses);
  return Math.round((fixed + custom) * 100) / 100;
}

export interface TripCompletenessStep {
  key: 'up' | 'down' | 'checker' | 'fuel' | 'expense' | 'reconciled';
  label: string;
  done: boolean;
  weight: number;
  detail: string;
}

export interface TripCompletenessResult {
  percent: number;
  isComplete: boolean;
  steps: TripCompletenessStep[];
  missingLabels: string[];
}

export function findMatchingTripExpense(
  expenses: TripExpenseRecord[],
  params: {
    operationalDate: string;
    vehicleRegNo: string;
    vehicleId?: string;
    upTripId?: string;
    downTripId?: string;
    reconciliationId?: string;
  }
): TripExpenseRecord | undefined {
  if (!Array.isArray(expenses) || expenses.length === 0) return undefined;

  if (params.reconciliationId) {
    const byRecon = expenses.find((e) => e.reconciliationId === params.reconciliationId);
    if (byRecon) return byRecon;
  }

  if (params.upTripId || params.downTripId) {
    const byTrip = expenses.find(
      (e) =>
        (params.upTripId && e.upTripId && e.upTripId === params.upTripId) ||
        (params.downTripId && e.downTripId && e.downTripId === params.downTripId)
    );
    if (byTrip) return byTrip;
  }

  const targetReg = normalizeRegNo(params.vehicleRegNo);
  return expenses.find((e) => {
    if (e.operationalDate !== params.operationalDate) return false;
    const sameVeh =
      (params.vehicleId && e.vehicleId && e.vehicleId === params.vehicleId) ||
      (targetReg && normalizeRegNo(e.vehicleRegNo) === targetReg);
    if (!sameVeh) return false;

    // Prevent cross-matching a second trip on the same day if expense is bound to different trip IDs
    if (params.upTripId && e.upTripId && e.upTripId !== params.upTripId) return false;
    if (params.downTripId && e.downTripId && e.downTripId !== params.downTripId) return false;
    return true;
  });
}

function hasCheckerData(trip?: Schedule): boolean {
  if (!trip) return false;
  return (
    trip.checkerCounterSeats !== undefined &&
    trip.checkerCounterSeats !== null &&
    trip.checkerRoadSeats !== undefined &&
    trip.checkerRoadSeats !== null
  );
}

export function evaluateTripCompleteness(params: {
  upTrip?: Schedule;
  downTrip?: Schedule;
  upCheckerDone?: boolean;
  downCheckerDone?: boolean;
  hasFuelData: boolean;
  expense?: TripExpenseRecord | null;
  reconciliation?: Reconciliation | null;
}): TripCompletenessResult {
  const hasUp = Boolean(params.upTrip);
  const hasDown = Boolean(params.downTrip);

  const upChkDone =
    params.upCheckerDone !== undefined ? params.upCheckerDone : hasCheckerData(params.upTrip);
  const downChkDone =
    params.downCheckerDone !== undefined ? params.downCheckerDone : hasCheckerData(params.downTrip);

  // Checker is considered complete when both UP and DOWN trips exist and both are checked
  const checkerDone = hasUp && hasDown ? upChkDone && downChkDone : false;

  const hasExpense = Boolean(params.expense);
  const isReconciled = Boolean(
    params.reconciliation ||
      (hasUp && params.upTrip?.reconciled) ||
      (hasDown && params.downTrip?.reconciled)
  );

  const steps: TripCompletenessStep[] = [
    {
      key: 'up',
      label: 'আপ ট্রিপ ও বুকিং',
      done: hasUp,
      weight: 20,
      detail: hasUp ? `${params.upTrip?.tripNo || 'সম্পন্ন'}` : 'আপ ট্রিপ বাকি',
    },
    {
      key: 'down',
      label: 'ডাউন / ফিরতি ট্রিপ',
      done: hasDown,
      weight: 20,
      detail: hasDown ? `${params.downTrip?.tripNo || 'সম্পন্ন'}` : 'ফিরতি ট্রিপ বাকি',
    },
    {
      key: 'checker',
      label: 'চেকার যাচাই (আপ ও ডাউন)',
      done: checkerDone,
      weight: 20,
      detail: checkerDone
        ? 'উভয় ট্রিপ যাচাইকৃত'
        : upChkDone && !downChkDone
        ? 'ডাউন চেকার বাকি'
        : !upChkDone && downChkDone
        ? 'আপ চেকার বাকি'
        : 'চেকার এন্ট্রি বাকি',
    },
    {
      key: 'fuel',
      label: 'ফুয়েল ও কিমি এন্ট্রি',
      done: params.hasFuelData,
      weight: 20,
      detail: params.hasFuelData ? 'ফুয়েল যুক্ত হয়েছে' : 'ফুয়েল এন্ট্রি বাকি',
    },
    {
      key: 'expense',
      label: 'ট্রিপ খরচ এন্ট্রি',
      done: hasExpense,
      weight: 10,
      detail: hasExpense ? 'খরচ সংরক্ষিত' : 'খরচ এন্ট্রি বাকি',
    },
    {
      key: 'reconciled',
      label: 'হিসাব অনুমোদন',
      done: isReconciled,
      weight: 10,
      detail: isReconciled ? 'অনুমোদিত' : 'অনুমোদন বাকি',
    },
  ];

  const percent = steps.reduce((sum, step) => sum + (step.done ? step.weight : 0), 0);
  const missingLabels = steps.filter((s) => !s.done).map((s) => s.label);

  return {
    percent,
    isComplete: percent === 100,
    steps,
    missingLabels,
  };
}

export const DEFAULT_WAYBILL_OFFICE_PRESETS: WaybillOfficePresetItem[] = [
  {
    id: 'wb-preset-bank',
    side: 'debit',
    title: 'ব্যাংক জমা',
    defaultAmount: 0,
    isLocked: false,
    enabled: true,
    order: 1,
  },
  {
    id: 'wb-preset-gulistan',
    side: 'debit',
    title: 'গুলিস্থান',
    defaultAmount: 0,
    isLocked: false,
    enabled: true,
    order: 2,
  },
  {
    id: 'wb-preset-kadamtali',
    side: 'debit',
    title: 'কদমতলী',
    defaultAmount: 0,
    isLocked: false,
    enabled: true,
    order: 3,
  },
  {
    id: 'wb-preset-jatrabari',
    side: 'debit',
    title: 'যাত্রাবাড়ী',
    defaultAmount: 0,
    isLocked: false,
    enabled: true,
    order: 4,
  },
];

function roundMoney2(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export function normalizeWaybillOfficePresets(
  raw?: WaybillOfficePresetItem[] | null
): WaybillOfficePresetItem[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_WAYBILL_OFFICE_PRESETS.map((p) => ({ ...p }));
  }

  const seen = new Set<string>();
  const cleaned: WaybillOfficePresetItem[] = [];

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const id = String(item.id || `wb-preset-${i + 1}`).trim();
    const title = String(item.title || '').trim();
    if (!id || !title || seen.has(id)) continue;
    seen.add(id);

    const side = item.side === 'credit' ? 'credit' : 'debit';
    const rawAmt = Number(item.defaultAmount);
    const defaultAmount = Number.isFinite(rawAmt) && rawAmt >= 0 ? roundMoney2(rawAmt) : 0;

    cleaned.push({
      id,
      side,
      title,
      defaultAmount,
      isLocked: Boolean(item.isLocked),
      enabled: item.enabled !== false,
      order: Number.isFinite(Number(item.order)) ? Number(item.order) : i + 1,
    });
  }

  if (cleaned.length === 0) {
    return DEFAULT_WAYBILL_OFFICE_PRESETS.map((p) => ({ ...p }));
  }

  return cleaned
    .sort((a, b) => a.order - b.order)
    .map((item, idx) => ({ ...item, order: idx + 1 }));
}

export function computeWaybillSettlement(params: {
  upCollection: number;
  upTripExpense: number;
  fuelPaidExpense: number;
  downCollection: number;
  downTripExpense: number;
  vehicleRentTotal: number;
  officeCreditItems?: WaybillCustomEntry[] | null;
  officeDebitItems?: WaybillCustomEntry[] | null;
}): WaybillSettlementSummary {
  const upCollection = roundMoney2(Math.max(0, Number(params.upCollection) || 0));
  const upTripExpense = roundMoney2(Math.max(0, Number(params.upTripExpense) || 0));
  const fuelPaidExpense = roundMoney2(Math.max(0, Number(params.fuelPaidExpense) || 0));
  const downCollection = roundMoney2(Math.max(0, Number(params.downCollection) || 0));
  const downTripExpense = roundMoney2(Math.max(0, Number(params.downTripExpense) || 0));
  const vehicleRentTotal = roundMoney2(Math.max(0, Number(params.vehicleRentTotal) || 0));

  // Part 1: Up Trip Result = Up Collection - (Up Expense + Fuel Paid)
  const upNetResult = roundMoney2(upCollection - (upTripExpense + fuelPaidExpense));
  const autoUpCredit = upNetResult >= 0 ? upNetResult : 0;
  const autoUpDebit = upNetResult < 0 ? roundMoney2(Math.abs(upNetResult)) : 0;

  // Part 2: Down Trip Result = Down Collection - (Down Expense + Vehicle Rent (UP+DOWN))
  const downNetResult = roundMoney2(downCollection - (downTripExpense + vehicleRentTotal));
  const autoDownCredit = downNetResult >= 0 ? downNetResult : 0;
  const autoDownDebit = downNetResult < 0 ? roundMoney2(Math.abs(downNetResult)) : 0;

  // Part 3: Left (Credit) & Right (Debit)
  // Vehicle rent is NOT auto-credited because supervisors often pay the driver directly (keeping it in Part 2 expenses).
  // Office-collected vehicle rent or deposits are added manually via officeCreditItems.
  const autoVehicleRentCredit = 0;

  const extraCreditTotal = roundMoney2(
    (Array.isArray(params.officeCreditItems) ? params.officeCreditItems : []).reduce(
      (sum, item) => sum + Math.max(0, Number(item?.amount) || 0),
      0
    )
  );
  const extraDebitTotal = roundMoney2(
    (Array.isArray(params.officeDebitItems) ? params.officeDebitItems : []).reduce(
      (sum, item) => sum + Math.max(0, Number(item?.amount) || 0),
      0
    )
  );

  const finalCreditTotal = roundMoney2(
    autoUpCredit + autoDownCredit + extraCreditTotal
  );
  const finalDebitTotal = roundMoney2(autoUpDebit + autoDownDebit + extraDebitTotal);

  const diff = roundMoney2(finalCreditTotal - finalDebitTotal);
  const finalNetAmount = roundMoney2(Math.abs(diff));
  const finalDirection =
    diff < 0 ? 'OFFICE_PAY' : diff > 0 ? 'SUPERVISOR_DEPOSIT' : 'SETTLED';

  return {
    upCollection,
    upTripExpense,
    fuelPaidExpense,
    upNetResult,
    downCollection,
    downTripExpense,
    vehicleRentTotal,
    downNetResult,
    autoUpCredit,
    autoUpDebit,
    autoDownCredit,
    autoDownDebit,
    autoVehicleRentCredit,
    extraCreditTotal,
    extraDebitTotal,
    finalCreditTotal,
    finalDebitTotal,
    finalNetAmount,
    finalDirection,
  };
}
