import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { api } from '../services/api.ts';
import type {
  Vehicle,
  RouteItem,
  Schedule,
  Driver,
  TripChartSection,
  TripChartRow,
  SavedTripChart,
  SavedTripChartDraft,
  TripChartDateSummary,
  BulkChartTripEntry,
} from '../types/index.ts';
import type { NavTab } from '../components/Sidebar.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { useRealtime } from '../context/RealtimeContext.tsx';
import { useDataSync } from '../hooks/useDataSync.ts';
import { useBrandLogoUrl } from '../utils/brandAssets.ts';
import {
  printElementById,
  downloadElementAsPDF,
  generateElementPdfFile,
  generateElementPngFile,
  shareFilesWithFallback,
} from '../utils/pdfGenerator.ts';
import { renderSavedTripChartToImageFile } from '../utils/tripChartImageExport.ts';
import {
  getTodayDhakaDate,
  getTomorrowDhakaDate,
  toBengaliDigits,
  formatBengaliDate,
  formatTime12Hour,
  formatTaka,
  getBengaliDayPeriod,
} from '../utils/formatters.ts';
import {
  sortRoutesByNumber,
  stripRouteNumberPrefix,
} from '../utils/routeSort.ts';
import {
  sortVehiclesAscending,
  sortSupervisorsBengali,
} from '../utils/sortUtils.ts';
import { DigitalClockPicker } from '../components/DigitalClockPicker.tsx';
import { DateInput } from '../components/DateInput.tsx';
import {
  TableProperties,
  Calendar,
  Plus,
  Save,
  CheckCircle,
  AlertTriangle,
  Trash2,
  ArrowUp,
  ArrowDown,
  Clock,
  Search,
  Sparkles,
  Copy,
  Send,
  CalendarDays,
  X,
  Phone,
  Edit3,
  Check,
  Printer,
  Download,
  Share2,
  MessageCircle,
  FolderOpen,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  Image as ImageIcon,
} from 'lucide-react';

interface RowDraft extends SavedTripChartDraft {
  vehicleId: string;
  driver: string;
  supervisor: string;
  scheduleId?: string;
}

interface SlotGeneratorState {
  sectionId: string;
  startTime: string;
  count: number;
  intervalMinutes: number;
  mode: 'append' | 'replace';
}

function addMinutesToTime12h(timeStr: string, minutesToAdd: number): string {
  const match = (timeStr || '06:00 AM').match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  let h24 = 6;
  let m = 0;
  if (match) {
    let h = parseInt(match[1], 10);
    m = parseInt(match[2], 10);
    const p = match[3].toUpperCase();
    if (p === 'AM') {
      h24 = h === 12 ? 0 : h;
    } else {
      h24 = h === 12 ? 12 : h + 12;
    }
  }
  const totalMins = (h24 * 60 + m + minutesToAdd) % (24 * 60);
  const nextH24 = Math.floor(totalMins / 60);
  const nextM = totalMins % 60;
  const nextPeriod = nextH24 >= 12 ? 'PM' : 'AM';
  const nextH12 = nextH24 % 12 || 12;
  return `${String(nextH12).padStart(2, '0')}:${String(nextM).padStart(2, '0')} ${nextPeriod}`;
}

function shiftDateByDays(dateStr: string, deltaDays: number): string {
  try {
    const [y, m, d] = dateStr.split('-').map((n) => parseInt(n, 10));
    const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
    return dt.toISOString().split('T')[0];
  } catch {
    return getTodayDhakaDate();
  }
}

function getBengaliDayName(dateStr: string): string {
  const days = ['রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার', 'শনিবার'];
  try {
    const [y, m, d] = dateStr.split('-').map((n) => parseInt(n, 10));
    if (!y || !m || !d) return '';
    const dt = new Date(Date.UTC(y, m - 1, d));
    return days[dt.getUTCDay()] || '';
  } catch {
    return '';
  }
}

export const TripChartPage: React.FC<{ onNavigateTo?: (tab: NavTab) => void }> = ({
  onNavigateTo,
}) => {
  const { user, canDeleteTrips } = useAuth();
  const { sendMessage } = useRealtime();
  const brandLogoUrl = useBrandLogoUrl();
  const companyName = user?.company?.name || 'Transport Organization Management System';
  const companyLogo = user?.company?.logoUrl || brandLogoUrl;

  const todayDate = getTodayDhakaDate();
  const tomorrowDate = getTomorrowDhakaDate();

  // Single top operational date (default: tomorrow)
  const [targetDate, setTargetDate] = useState<string>(tomorrowDate);
  const [shareBanner, setShareBanner] = useState<{
    msg: string;
    waUrl: string;
    altFormat?: 'pdf' | 'png';
  } | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState<boolean>(false);
  const [groupShareModalOpen, setGroupShareModalOpen] = useState<boolean>(false);
  const [groupShareFormat, setGroupShareFormat] = useState<'png' | 'jpeg'>('png');
  const [groupShareNote, setGroupShareNote] = useState<string>('');
  const [sharingToGroup, setSharingToGroup] = useState<boolean>(false);
  const [groupShareSuccess, setGroupShareSuccess] = useState<string>('');

  // Master data
  const [masterTemplateSections, setMasterTemplateSections] = useState<TripChartSection[]>([]);
  const [sections, setSections] = useState<TripChartSection[]>([]);
  const [templateUpdatedAt, setTemplateUpdatedAt] = useState<string>('');
  const [templateDirty, setTemplateDirty] = useState<boolean>(false);
  const [editTemplateMode, setEditTemplateMode] = useState<boolean>(false);

  // Date-wise saved charts state
  const [savedChartSummaries, setSavedChartSummaries] = useState<TripChartDateSummary[]>([]);
  const [activeSavedChart, setActiveSavedChart] = useState<SavedTripChart | null>(null);
  const [chartTitle, setChartTitle] = useState<string>('');
  const [chartDirty, setChartDirty] = useState<boolean>(false);
  const [savingDatedChart, setSavingDatedChart] = useState<boolean>(false);
  const [savedListExpanded, setSavedListExpanded] = useState<boolean>(true);
  const [savedListQuery, setSavedListQuery] = useState<string>('');
  const [collapsedSectionIds, setCollapsedSectionIds] = useState<Record<string, boolean>>({});

  // Inline edit / delete state for created trips & saved dated charts
  const [editingRowIds, setEditingRowIds] = useState<Record<string, boolean>>({});
  const [editingRowBackups, setEditingRowBackups] = useState<
    Record<string, { row: TripChartRow; draft: RowDraft }>
  >({});
  const [savingRowId, setSavingRowId] = useState<string | null>(null);
  const [deleteChartModal, setDeleteChartModal] = useState<{
    summary: TripChartDateSummary;
    deleteSchedules: boolean;
  } | null>(null);
  const [deletingChart, setDeletingChart] = useState<boolean>(false);
  const [deleteCreatedRowModal, setDeleteCreatedRowModal] = useState<{
    sectionId: string;
    rowId: string;
    schedule: Schedule;
  } | null>(null);
  const [deletingCreatedRow, setDeletingCreatedRow] = useState<boolean>(false);

  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [routes, setRoutes] = useState<RouteItem[]>([]);
  const [supervisors, setSupervisors] = useState<{ id: string; name: string }[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [existingSchedules, setExistingSchedules] = useState<Schedule[]>([]);
  const [allDayRelatedSchedules, setAllDayRelatedSchedules] = useState<Schedule[]>([]);

  // Per-row daily assignment state keyed by row.id
  const [rowDrafts, setRowDrafts] = useState<Record<string, RowDraft>>({});

  // Filters & search
  const [selectedSectionFilter, setSelectedSectionFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // UI states
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingDaySchedules, setLoadingDaySchedules] = useState<boolean>(false);
  const [savingTemplate, setSavingTemplate] = useState<boolean>(false);
  const [submittingBulk, setSubmittingBulk] = useState<boolean>(false);
  const [fillingYesterday, setFillingYesterday] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');
  const [showIncompleteAlert, setShowIncompleteAlert] = useState<boolean>(false);

  // Modals
  const [newSectionModalOpen, setNewSectionModalOpen] = useState<boolean>(false);
  const [newSectionTitle, setNewSectionTitle] = useState<string>('');
  const [newSectionPhone, setNewSectionPhone] = useState<string>('');
  const [newSectionRouteId, setNewSectionRouteId] = useState<string>('');
  const [newSectionStartTime, setNewSectionStartTime] = useState<string>('06:00 AM');
  const [newSectionRowCount, setNewSectionRowCount] = useState<number>(10);
  const [newSectionInterval, setNewSectionInterval] = useState<number>(30);

  const [slotGenModal, setSlotGenModal] = useState<SlotGeneratorState | null>(null);

  const companyScopeKey = user?.companyId || localStorage.getItem('zb_active_company_id') || 'default';
  const getLocalDraftStorageKey = useCallback(
    (dateStr: string) => `zb_trip_chart_draft_${companyScopeKey}_${dateStr}`,
    [companyScopeKey]
  );

  const upRoutes = useMemo(
    () => sortRoutesByNumber(routes.filter((r) => r.status === 'active' && r.direction === 'UP')),
    [routes]
  );

  const routeMap = useMemo(() => new Map(routes.map((r) => [r.id, r])), [routes]);
  const vehicleMap = useMemo(() => new Map(vehicles.map((v) => [v.id, v])), [vehicles]);

  const loadSavedChartSummaries = useCallback(async () => {
    try {
      const res = await api.getSavedTripCharts();
      setSavedChartSummaries(res.summaries || []);
    } catch (err) {
      console.error('Failed to load saved chart summaries:', err);
    }
  }, []);

  const loadPrerequisites = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [tmplRes, vRes, rRes, sRes, dRes, savedListRes] = await Promise.all([
        api.getTripChartTemplate(),
        api.getVehicles(),
        api.getRoutes(),
        api.getSupervisors(),
        api.getDrivers(),
        api.getSavedTripCharts().catch(() => ({ success: true, charts: [], summaries: [] })),
      ]);

      setVehicles(sortVehiclesAscending((vRes.vehicles || []).filter((v) => v.status === 'active')));
      setRoutes(rRes.routes || []);
      setSupervisors(sortSupervisorsBengali((sRes.supervisors || []).filter((s) => s.status !== 'inactive')));
      setDrivers((dRes.drivers || []).filter((d) => d.status !== 'inactive'));
      setSavedChartSummaries(savedListRes?.summaries || []);

      if (tmplRes?.template) {
        const tmplSecs = tmplRes.template.sections || [];
        setMasterTemplateSections(tmplSecs);
        setSections((prev) => (prev.length > 0 ? prev : tmplSecs));
        setTemplateUpdatedAt(tmplRes.template.updatedAt || '');
        setTemplateDirty(false);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'ডিজিটাল ট্রিপ চার্ট ডাটা লোড করা যায়নি।');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDayData = useCallback(
    async (options?: { preserveEdits?: boolean }) => {
      setLoadingDaySchedules(true);
      try {
        const [schedRes, chartRes] = await Promise.all([
          api.getSchedules({ date: targetDate }),
          api.getSavedTripChartByDate(targetDate).catch(() => ({ success: true, chart: null })),
        ]);
        const activeList = (schedRes.schedules || []).filter((s) => s.status !== 'cancelled');
        setAllDayRelatedSchedules(activeList);
        setExistingSchedules(
          activeList.filter((s) => s.date === targetDate && s.direction === 'UP')
        );

        if (!options?.preserveEdits) {
          const saved = chartRes?.chart || null;
          setActiveSavedChart(saved);
          if (saved) {
            setSections(saved.sections || []);
            setRowDrafts(saved.drafts || {});
            setChartTitle(saved.title || '');
            setChartDirty(false);
          } else {
            if (masterTemplateSections.length > 0) {
              setSections(masterTemplateSections);
            }
            let localDrafts: Record<string, RowDraft> = {};
            let hasLocal = false;
            try {
              const raw = localStorage.getItem(getLocalDraftStorageKey(targetDate));
              if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed?.drafts && typeof parsed.drafts === 'object') {
                  localDrafts = parsed.drafts;
                  hasLocal = Object.keys(localDrafts).length > 0;
                }
                if (typeof parsed?.title === 'string') {
                  setChartTitle(parsed.title);
                } else {
                  setChartTitle('');
                }
              } else {
                setChartTitle('');
              }
            } catch {
              setChartTitle('');
            }
            setRowDrafts(localDrafts);
            setChartDirty(hasLocal);
          }
          setEditingRowIds({});
          setEditingRowBackups({});
        }
      } catch (err) {
        console.error('Failed to load day schedules/chart:', err);
      } finally {
        setLoadingDaySchedules(false);
      }
    },
    [targetDate, masterTemplateSections, getLocalDraftStorageKey]
  );

  useEffect(() => {
    loadPrerequisites();
  }, [loadPrerequisites]);

  useEffect(() => {
    loadDayData();
  }, [loadDayData]);

  const handleSyncRefresh = useCallback(() => {
    loadDayData({ preserveEdits: true });
    loadSavedChartSummaries();
  }, [loadDayData, loadSavedChartSummaries]);

  useDataSync(handleSyncRefresh);

  // When targetDate changes, reset any stale incomplete alert & section filter if invalid
  useEffect(() => {
    setShowIncompleteAlert(false);
    setSuccessMsg('');
    setErrorMsg('');
    setSelectedSectionFilter('ALL');
  }, [targetDate]);

  // Match template rows to existing UP schedules on targetDate
  // Strategy: match by saved scheduleId first, then greedy 1-to-1 by (routeId + departureTime)
  const matchedScheduleByRowId = useMemo(() => {
    const map = new Map<string, Schedule>();
    const consumedScheduleIds = new Set<string>();

    // Pass 1: Explicit scheduleId links stored on rowDrafts
    for (const sec of sections) {
      for (const row of sec.rows || []) {
        const linkedId = rowDrafts[row.id]?.scheduleId;
        if (!linkedId) continue;
        const exact = existingSchedules.find(
          (s) => s.id === linkedId && !consumedScheduleIds.has(s.id)
        );
        if (exact) {
          consumedScheduleIds.add(exact.id);
          map.set(row.id, exact);
        }
      }
    }

    // Pass 2: Fallback by (departureTime + routeId, ignoring deleted/missing routeIds)
    for (const sec of sections) {
      for (const row of sec.rows || []) {
        if (map.has(row.id)) continue;
        const rawEffRouteId = row.routeId || sec.defaultRouteId || upRoutes[0]?.id || '';
        const effRouteExists = rawEffRouteId ? upRoutes.some((r) => r.id === rawEffRouteId) : false;
        const match = existingSchedules.find((s) => {
          if (consumedScheduleIds.has(s.id)) return false;
          if (s.departureTime.trim() !== row.departureTime.trim()) return false;
          if (effRouteExists && s.routeId !== rawEffRouteId) return false;
          return true;
        });
        if (match) {
          consumedScheduleIds.add(match.id);
          map.set(row.id, match);
        }
      }
    }
    return map;
  }, [sections, existingSchedules, rowDrafts, upRoutes]);

  // Identify vehicles currently in Night Hold so they show "নাইট হোল্ড" & cannot be double-booked
  const nightHoldVehicleIds = useMemo(() => {
    const holdSet = new Set<string>();
    for (const s of allDayRelatedSchedules) {
      const isHoldOnTarget = s.date === targetDate && Boolean(s.isNightHold) && !s.reconciled;
      const isPrevDayUnreturnedHold =
        s.direction === 'UP' &&
        Boolean(s.isNightHold) &&
        !s.returnTripCreated &&
        !s.reconciled &&
        s.date !== targetDate;
      if ((isHoldOnTarget || isPrevDayUnreturnedHold) && s.vehicleId) {
        holdSet.add(s.vehicleId);
      }
    }
    return holdSet;
  }, [allDayRelatedSchedules, targetDate]);

  const orderedVehiclesForSelect = useMemo(() => {
    const avail = sortVehiclesAscending(vehicles.filter((v) => !nightHoldVehicleIds.has(v.id)));
    const held = sortVehiclesAscending(vehicles.filter((v) => nightHoldVehicleIds.has(v.id)));
    return [...avail, ...held];
  }, [vehicles, nightHoldVehicleIds]);

  // Pre-compute duplicate collisions & per-vehicle daily UP trip count
  const rowComputation = useMemo(() => {
    const perRowStatus = new Map<
      string,
      {
        createdSchedule?: Schedule;
        draft: RowDraft;
        state: 'created' | 'empty' | 'incomplete' | 'duplicate' | 'ready';
        errorText?: string;
        duplicateText?: string;
        tripSeqLabel?: string;
        effRouteId: string;
        vehicleRent: number;
      }
    >();

    // Track (vehicleId + time) seen on targetDate from existing DB schedules first
    const seenVehicleTime = new Map<string, string>();
    const vehicleDayCounts = new Map<string, number>();

    for (const s of existingSchedules) {
      if (!s.vehicleId) continue;
      const vtKey = `${s.vehicleId}::${s.departureTime.trim()}`;
      if (!seenVehicleTime.has(vtKey)) {
        seenVehicleTime.set(vtKey, s.tripNo);
      }
      vehicleDayCounts.set(s.vehicleId, (vehicleDayCounts.get(s.vehicleId) || 0) + 1);
    }

    for (const sec of sections) {
      for (const row of sec.rows || []) {
        const effRouteId = row.routeId || sec.defaultRouteId || upRoutes[0]?.id || '';
        const linkedRoute = effRouteId ? routeMap.get(effRouteId) : undefined;
        const vehicleRent = Number(linkedRoute?.baseFare || 0);
        const createdSchedule = matchedScheduleByRowId.get(row.id);

        if (createdSchedule) {
          const isEditingThisRow = Boolean(editingRowIds[row.id]);
          const createdVeh = createdSchedule.vehicleId ? vehicleMap.get(createdSchedule.vehicleId) : undefined;
          const activeDraft: RowDraft = isEditingThisRow && rowDrafts[row.id]
            ? rowDrafts[row.id]
            : {
                vehicleId: createdSchedule.vehicleId || '',
                driver: createdSchedule.driver?.trim() || createdVeh?.driverName?.trim() || '',
                supervisor: createdSchedule.supervisor,
                scheduleId: createdSchedule.id,
              };
          perRowStatus.set(row.id, {
            createdSchedule,
            draft: activeDraft,
            state: 'created',
            tripSeqLabel: createdSchedule.tripSequenceLabel,
            effRouteId,
            vehicleRent: createdSchedule.vehicleRent ?? vehicleRent,
          });
          continue;
        }

        const draft = rowDrafts[row.id] || { vehicleId: '', driver: '', supervisor: '' };
        const hasVeh = Boolean(draft.vehicleId.trim());
        const hasSup = Boolean(draft.supervisor.trim());

        if (!hasVeh && !hasSup) {
          perRowStatus.set(row.id, {
            draft,
            state: 'empty',
            effRouteId,
            vehicleRent,
          });
          continue;
        }

        if (!hasSup) {
          perRowStatus.set(row.id, {
            draft,
            state: 'incomplete',
            errorText: 'সুপারভাইজার দিন',
            effRouteId,
            vehicleRent,
          });
          continue;
        }

        if (!hasVeh) {
          perRowStatus.set(row.id, {
            draft,
            state: 'ready',
            effRouteId,
            vehicleRent,
          });
          continue;
        }

        const vtKey = `${draft.vehicleId}::${row.departureTime.trim()}`;
        const existingDup = seenVehicleTime.get(vtKey);
        if (existingDup) {
          perRowStatus.set(row.id, {
            draft,
            state: 'duplicate',
            duplicateText: `ডুপ্লিকেট (${existingDup})`,
            effRouteId,
            vehicleRent,
          });
          continue;
        }

        seenVehicleTime.set(vtKey, `${sec.title} #${row.serialNo}`);
        const nextCount = (vehicleDayCounts.get(draft.vehicleId) || 0) + 1;
        vehicleDayCounts.set(draft.vehicleId, nextCount);
        const tripSeqLabel =
          nextCount === 2
            ? '২য় ট্রিপ'
            : nextCount === 3
            ? '৩য় ট্রিপ'
            : nextCount === 4
            ? '৪র্থ ট্রিপ'
            : nextCount > 4
            ? `${toBengaliDigits(nextCount)}তম ট্রিপ`
            : undefined;

        perRowStatus.set(row.id, {
          draft,
          state: 'ready',
          tripSeqLabel,
          effRouteId,
          vehicleRent,
        });
      }
    }

    return perRowStatus;
  }, [sections, existingSchedules, matchedScheduleByRowId, rowDrafts, editingRowIds, upRoutes, routeMap, vehicleMap]);

  // Summary counts across entire chart
  const summaryCounts = useMemo(() => {
    let total = 0;
    let created = 0;
    let ready = 0;
    let incomplete = 0;
    let duplicate = 0;
    let empty = 0;
    for (const info of rowComputation.values()) {
      total++;
      if (info.state === 'created') created++;
      else if (info.state === 'ready') ready++;
      else if (info.state === 'incomplete') incomplete++;
      else if (info.state === 'duplicate') duplicate++;
      else empty++;
    }
    return { total, created, ready, incomplete, duplicate, empty };
  }, [rowComputation]);

  // Auto-backup drafts locally per date so unsubmitted entries survive accidental navigation
  useEffect(() => {
    if (loading || loadingDaySchedules) return;
    try {
      const hasAny = Object.values(rowDrafts).some(
        (d) => d && (d.vehicleId || d.supervisor || d.driver || d.scheduleId)
      );
      if (hasAny) {
        localStorage.setItem(
          getLocalDraftStorageKey(targetDate),
          JSON.stringify({ title: chartTitle, drafts: rowDrafts, savedAt: new Date().toISOString() })
        );
      } else {
        localStorage.removeItem(getLocalDraftStorageKey(targetDate));
      }
    } catch {}
  }, [rowDrafts, chartTitle, targetDate, loading, loadingDaySchedules, getLocalDraftStorageKey]);

  // Update draft for a row (auto-populates driver when vehicle changes!)
  const updateRowDraft = (rowId: string, patch: Partial<RowDraft>) => {
    setChartDirty(true);
    setRowDrafts((prev) => {
      const current = prev[rowId] || { vehicleId: '', driver: '', supervisor: '' };
      const next: RowDraft = { ...current, ...patch };
      if (patch.vehicleId !== undefined) {
        if (!patch.vehicleId) {
          next.driver = '';
        } else {
          const v = vehicleMap.get(patch.vehicleId);
          next.driver = v?.driverName?.trim() || '';
        }
      }
      return { ...prev, [rowId]: next };
    });
  };

  // Template/chart section mutation helpers
  const mutateSections = (updater: (prev: TripChartSection[]) => TripChartSection[]) => {
    setSections((prev) => updater(prev));
    setTemplateDirty(true);
    setChartDirty(true);
  };

  const handleUpdateSectionMeta = (sectionId: string, patch: Partial<TripChartSection>) => {
    mutateSections((prev) =>
      prev.map((sec) => {
        if (sec.id !== sectionId) return sec;
        const updated = { ...sec, ...patch };
        // If defaultRouteId changed, optionally propagate to rows that matched the old default
        if (patch.defaultRouteId !== undefined) {
          updated.rows = sec.rows.map((r) =>
            !r.routeId || r.routeId === sec.defaultRouteId
              ? { ...r, routeId: patch.defaultRouteId || '' }
              : r
          );
        }
        return updated;
      })
    );
  };

  const handleUpdateRow = (sectionId: string, rowId: string, patch: Partial<TripChartRow>) => {
    mutateSections((prev) =>
      prev.map((sec) => {
        if (sec.id !== sectionId) return sec;
        return {
          ...sec,
          rows: sec.rows.map((r) => (r.id === rowId ? { ...r, ...patch } : r)),
        };
      })
    );
  };

  const handleAddRowToSection = (sectionId: string) => {
    mutateSections((prev) =>
      prev.map((sec) => {
        if (sec.id !== sectionId) return sec;
        const lastRow = sec.rows[sec.rows.length - 1];
        const nextSerial = sec.rows.length > 0 ? Math.max(...sec.rows.map((r) => r.serialNo)) + 1 : 1;
        const nextTime = lastRow ? addMinutesToTime12h(lastRow.departureTime, 30) : '06:00 AM';
        const newRow: TripChartRow = {
          id: `row-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          serialNo: nextSerial,
          departureTime: nextTime,
          routeId: lastRow?.routeId || sec.defaultRouteId || upRoutes[0]?.id || '',
        };
        return { ...sec, rows: [...sec.rows, newRow] };
      })
    );
  };

  const handleDeleteRow = (sectionId: string, rowId: string) => {
    mutateSections((prev) =>
      prev.map((sec) => {
        if (sec.id !== sectionId) return sec;
        const filtered = sec.rows.filter((r) => r.id !== rowId);
        return {
          ...sec,
          rows: filtered.map((r, idx) => ({ ...r, serialNo: idx + 1 })),
        };
      })
    );
  };

  const handleMoveRow = (sectionId: string, rowId: string, delta: -1 | 1) => {
    mutateSections((prev) =>
      prev.map((sec) => {
        if (sec.id !== sectionId) return sec;
        const idx = sec.rows.findIndex((r) => r.id === rowId);
        const swapIdx = idx + delta;
        if (idx === -1 || swapIdx < 0 || swapIdx >= sec.rows.length) return sec;
        const cloned = [...sec.rows];
        [cloned[idx], cloned[swapIdx]] = [cloned[swapIdx], cloned[idx]];
        return {
          ...sec,
          rows: cloned.map((r, i) => ({ ...r, serialNo: i + 1 })),
        };
      })
    );
  };

  const handleDeleteSection = (sectionId: string) => {
    if (sections.length <= 1) {
      setErrorMsg('কমপক্ষে একটি সেকশন চার্টে থাকতে হবে।');
      return;
    }
    mutateSections((prev) =>
      prev
        .filter((s) => s.id !== sectionId)
        .map((s, idx) => ({ ...s, sortOrder: idx + 1 }))
    );
    if (selectedSectionFilter === sectionId) {
      setSelectedSectionFilter('ALL');
    }
  };

  const handleCreateSection = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSectionTitle.trim()) return;
    const count = Math.max(1, Math.min(60, Number(newSectionRowCount) || 5));
    const interval = Math.max(5, Math.min(240, Number(newSectionInterval) || 30));
    const chosenRouteId = newSectionRouteId || upRoutes[0]?.id || '';
    const rows: TripChartRow[] = [];
    for (let i = 0; i < count; i++) {
      rows.push({
        id: `row-${Date.now()}-${i}-${Math.floor(Math.random() * 1000)}`,
        serialNo: i + 1,
        departureTime: addMinutesToTime12h(newSectionStartTime, i * interval),
        routeId: chosenRouteId,
      });
    }
    const newSec: TripChartSection = {
      id: `sec-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      title: newSectionTitle.trim(),
      contactPhone: newSectionPhone.trim(),
      defaultRouteId: chosenRouteId,
      sortOrder: sections.length + 1,
      rows,
    };
    mutateSections((prev) => [...prev, newSec]);
    setNewSectionModalOpen(false);
    setNewSectionTitle('');
    setNewSectionPhone('');
  };

  const handleApplySlotGenerator = (e: React.FormEvent) => {
    e.preventDefault();
    if (!slotGenModal) return;
    const { sectionId, startTime, count, intervalMinutes, mode } = slotGenModal;
    const safeCount = Math.max(1, Math.min(60, Number(count) || 5));
    const safeInterval = Math.max(5, Math.min(240, Number(intervalMinutes) || 20));

    mutateSections((prev) =>
      prev.map((sec) => {
        if (sec.id !== sectionId) return sec;
        const baseRows = mode === 'replace' ? [] : [...sec.rows];
        const startSerial = baseRows.length + 1;
        const routeForNew = sec.defaultRouteId || upRoutes[0]?.id || '';
        const added: TripChartRow[] = [];
        for (let i = 0; i < safeCount; i++) {
          added.push({
            id: `row-${Date.now()}-${i}-${Math.floor(Math.random() * 1000)}`,
            serialNo: startSerial + i,
            departureTime: addMinutesToTime12h(startTime, i * safeInterval),
            routeId: routeForNew,
          });
        }
        return { ...sec, rows: [...baseRows, ...added] };
      })
    );
    setSlotGenModal(null);
  };

  const handleSaveTemplate = async () => {
    setSavingTemplate(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await api.saveTripChartTemplate(sections);
      setMasterTemplateSections(res.template.sections || []);
      setSections(res.template.sections || []);
      setTemplateUpdatedAt(res.template.updatedAt || '');
      setTemplateDirty(false);
      setSuccessMsg('মাস্টার সময়সূচি টেমপ্লেট স্থায়ীভাবে ডাটাবেইজে সংরক্ষণ করা হয়েছে।');
    } catch (err: any) {
      setErrorMsg(err.message || 'টেমপ্লেট সংরক্ষণ করা যায়নি।');
    } finally {
      setSavingTemplate(false);
    }
  };

  const buildCombinedDraftSnapshot = useCallback(
    (overrideDrafts?: Record<string, RowDraft>, createdLinks?: Record<string, string>) => {
      const baseDrafts = overrideDrafts || rowDrafts;
      const snapshot: Record<string, SavedTripChartDraft> = {};
      for (const sec of sections) {
        for (const row of sec.rows || []) {
          const linkedCreated = matchedScheduleByRowId.get(row.id);
          const d = baseDrafts[row.id];
          const explicitSchedId = createdLinks?.[row.id] || d?.scheduleId || linkedCreated?.id;
          if (d && (d.vehicleId || d.supervisor || d.driver || explicitSchedId)) {
            snapshot[row.id] = {
              vehicleId: d.vehicleId || '',
              driver: d.driver || '',
              supervisor: d.supervisor || '',
              ...(explicitSchedId ? { scheduleId: explicitSchedId } : {}),
            };
          } else if (linkedCreated) {
            snapshot[row.id] = {
              vehicleId: linkedCreated.vehicleId || '',
              driver: linkedCreated.driver || '',
              supervisor: linkedCreated.supervisor || '',
              scheduleId: linkedCreated.id,
            };
          }
        }
      }
      return snapshot;
    },
    [sections, rowDrafts, matchedScheduleByRowId]
  );

  const handleSaveDatedChart = async (silent: boolean = false) => {
    if (sections.length === 0) {
      if (!silent) setErrorMsg('সেভ করার জন্য চার্টে কমপক্ষে একটি সেকশন থাকতে হবে।');
      return;
    }
    setSavingDatedChart(true);
    if (!silent) {
      setErrorMsg('');
      setSuccessMsg('');
    }
    try {
      const draftsSnapshot = buildCombinedDraftSnapshot();
      const res = await api.saveTripChartForDate(targetDate, {
        title: chartTitle.trim(),
        sections,
        drafts: draftsSnapshot,
        createdCount: existingSchedules.length,
      });
      setActiveSavedChart(res.chart);
      setChartDirty(false);
      try {
        localStorage.removeItem(getLocalDraftStorageKey(targetDate));
      } catch {}
      await loadSavedChartSummaries();
      if (!silent) {
        setSuccessMsg(
          `সফল! ${formatBengaliDate(targetDate)} তারিখের ডিজিটাল ট্রিপ চার্ট স্থায়ীভাবে সেভ হয়েছে।`
        );
      }
    } catch (err: any) {
      if (!silent) {
        setErrorMsg(err.message || 'তারিখসহ ডিজিটাল চার্ট সেভ করা যায়নি।');
      }
    } finally {
      setSavingDatedChart(false);
    }
  };

  const handleStartEditCreatedRow = (secId: string, row: TripChartRow, createdSchedule: Schedule) => {
    const createdVeh = createdSchedule.vehicleId ? vehicleMap.get(createdSchedule.vehicleId) : undefined;
    const currentDraft: RowDraft = {
      vehicleId: createdSchedule.vehicleId || '',
      driver: createdSchedule.driver?.trim() || createdVeh?.driverName?.trim() || '',
      supervisor: createdSchedule.supervisor || '',
      scheduleId: createdSchedule.id,
    };
    setEditingRowBackups((prev) => ({
      ...prev,
      [row.id]: { row: { ...row }, draft: { ...currentDraft } },
    }));
    setRowDrafts((prev) => ({ ...prev, [row.id]: currentDraft }));
    setEditingRowIds((prev) => ({ ...prev, [row.id]: true }));
  };

  const handleCancelEditCreatedRow = (secId: string, rowId: string) => {
    const backup = editingRowBackups[rowId];
    if (backup) {
      setSections((prev) =>
        prev.map((sec) =>
          sec.id === secId
            ? { ...sec, rows: sec.rows.map((r) => (r.id === rowId ? backup.row : r)) }
            : sec
        )
      );
      setRowDrafts((prev) => ({ ...prev, [rowId]: backup.draft }));
    }
    setEditingRowIds((prev) => {
      const next = { ...prev };
      delete next[rowId];
      return next;
    });
    setEditingRowBackups((prev) => {
      const next = { ...prev };
      delete next[rowId];
      return next;
    });
  };

  const handleSaveEditCreatedRow = async (
    sec: TripChartSection,
    row: TripChartRow,
    createdSchedule: Schedule
  ) => {
    const draft = rowDrafts[row.id];
    if (!draft || !draft.supervisor?.trim()) {
      setErrorMsg('এডিট সেভ করতে সুপারভাইজার নির্বাচন করা আবশ্যক।');
      return;
    }
    const effRouteId = row.routeId || sec.defaultRouteId || upRoutes[0]?.id || '';
    setSavingRowId(row.id);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await api.updateSchedule(createdSchedule.id, {
        departureTime: row.departureTime,
        vehicleId: draft.vehicleId || '',
        supervisor: draft.supervisor.trim(),
        routeId: effRouteId,
        driver: draft.driver || '',
        updateReason: 'ডিজিটাল ট্রিপ চার্ট থেকে এডিট করা হয়েছে',
      });

      const updatedSched = res.schedule;
      const updatedDrafts: Record<string, RowDraft> = {
        ...rowDrafts,
        [row.id]: {
          vehicleId: updatedSched.vehicleId || '',
          driver: updatedSched.driver || '',
          supervisor: updatedSched.supervisor || '',
          scheduleId: updatedSched.id,
        },
      };
      setRowDrafts(updatedDrafts);
      setEditingRowIds((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });
      setEditingRowBackups((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });

      // Keep saved dated chart in sync automatically if it exists or user wants it preserved
      const snapshot = buildCombinedDraftSnapshot(updatedDrafts);
      const savedChartRes = await api.saveTripChartForDate(targetDate, {
        title: chartTitle.trim(),
        sections,
        drafts: snapshot,
      });
      setActiveSavedChart(savedChartRes.chart);
      setChartDirty(false);

      await Promise.all([loadDayData({ preserveEdits: true }), loadSavedChartSummaries()]);
      setSuccessMsg(`ট্রিপ ${updatedSched.tripNo} এর তথ্য সফলভাবে এডিট ও সেভ করা হয়েছে।`);
    } catch (err: any) {
      setErrorMsg(err.message || 'ট্রিপ এডিট সংরক্ষণ করা যায়নি।');
    } finally {
      setSavingRowId(null);
    }
  };

  const handleConfirmDeleteCreatedRow = async () => {
    if (!deleteCreatedRowModal) return;
    const { rowId, schedule } = deleteCreatedRowModal;
    setDeletingCreatedRow(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await api.deleteSchedule(schedule.id);
      const nextDrafts = { ...rowDrafts };
      delete nextDrafts[rowId];
      setRowDrafts(nextDrafts);
      setDeleteCreatedRowModal(null);

      if (activeSavedChart) {
        const snapshot = buildCombinedDraftSnapshot(nextDrafts);
        const savedChartRes = await api.saveTripChartForDate(targetDate, {
          title: chartTitle.trim(),
          sections,
          drafts: snapshot,
          createdCount: Math.max(0, existingSchedules.length - 1),
        });
        setActiveSavedChart(savedChartRes.chart);
        setChartDirty(false);
      }

      await Promise.all([loadDayData({ preserveEdits: true }), loadSavedChartSummaries()]);
      setSuccessMsg(`ট্রিপ ${schedule.tripNo} সফলভাবে ডিলিট করা হয়েছে।`);
    } catch (err: any) {
      setErrorMsg(err.message || 'ট্রিপটি ডিলিট করা যায়নি।');
    } finally {
      setDeletingCreatedRow(false);
    }
  };

  const handleConfirmDeleteSavedChart = async () => {
    if (!deleteChartModal) return;
    const { summary, deleteSchedules } = deleteChartModal;
    setDeletingChart(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await api.deleteSavedTripChart(summary.date, { deleteSchedules });
      setDeleteChartModal(null);

      if (summary.date === targetDate) {
        setActiveSavedChart(null);
        setChartTitle('');
        setChartDirty(false);
        setRowDrafts({});
        try {
          localStorage.removeItem(getLocalDraftStorageKey(summary.date));
        } catch {}
        if (masterTemplateSections.length > 0) {
          setSections(masterTemplateSections);
        }
      }

      await Promise.all([
        loadDayData(),
        loadSavedChartSummaries(),
      ]);

      const parts: string[] = [`${formatBengaliDate(summary.date)} তারিখের সংরক্ষিত চার্ট ডিলিট হয়েছে`];
      if (res.deletedSchedulesCount > 0) {
        parts.push(`${toBengaliDigits(res.deletedSchedulesCount)}টি খালি আপ ট্রিপ মুছে ফেলা হয়েছে`);
      }
      if (res.skippedBookedCount > 0) {
        parts.push(`${toBengaliDigits(res.skippedBookedCount)}টি বুকিংযুক্ত/সমন্বিত ট্রিপ সুরক্ষিত আছে`);
      }
      setSuccessMsg(`${parts.join(' · ')}।`);
    } catch (err: any) {
      setErrorMsg(err.message || 'সংরক্ষিত চার্ট ডিলিট করা যায়নি।');
    } finally {
      setDeletingChart(false);
    }
  };

  const handleFillFromPreviousDay = async () => {
    setFillingYesterday(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const prevDate = shiftDateByDays(targetDate, -1);
      const res = await api.getSchedules({
        date: prevDate,
        exactDateOnly: true,
        direction: 'UP',
      });
      const prevUpTrips = (res.schedules || []).filter((s) => s.status !== 'cancelled');
      if (prevUpTrips.length === 0) {
        setErrorMsg(`পূর্বের দিন (${formatBengaliDate(prevDate)}) কোনো আপ ট্রিপ পাওয়া যায়নি।`);
        return;
      }

      const usedPrevIds = new Set<string>();
      const nextDrafts: Record<string, RowDraft> = { ...rowDrafts };
      let filledCount = 0;

      for (const sec of sections) {
        for (const row of sec.rows || []) {
          const info = rowComputation.get(row.id);
          if (info?.state === 'created') continue;
          const existingDraft = nextDrafts[row.id];
          if (existingDraft?.vehicleId || existingDraft?.supervisor) continue;

          const effRouteId = row.routeId || sec.defaultRouteId || '';
          const match = prevUpTrips.find((p) => {
            if (usedPrevIds.has(p.id)) return false;
            if (p.departureTime.trim() !== row.departureTime.trim()) return false;
            if (effRouteId && p.routeId !== effRouteId) return false;
            return true;
          });
          if (match) {
            usedPrevIds.add(match.id);
            const activeVeh = vehicleMap.get(match.vehicleId);
            if (activeVeh) {
              nextDrafts[row.id] = {
                vehicleId: match.vehicleId,
                driver: match.driver || activeVeh.driverName || '',
                supervisor: match.supervisor || '',
              };
              filledCount++;
            }
          }
        }
      }

      setRowDrafts(nextDrafts);
      if (filledCount > 0) {
        setSuccessMsg(
          `পূর্বের দিন (${formatBengaliDate(prevDate)}) থেকে ${toBengaliDigits(filledCount)}টি সারিতে গাড়ি ও সুপারভাইজার বসানো হয়েছে। যাচাই করে সাবমিট করুন।`
        );
      } else {
        setErrorMsg('সময়সূচির ফাঁকা সারির সাথে মিল রেখে পূর্বের দিনের কোনো ট্রিপ পাওয়া যায়নি।');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'পূর্বের দিনের তথ্য আনা যায়নি।');
    } finally {
      setFillingYesterday(false);
    }
  };

  const handleBulkSubmit = async () => {
    setErrorMsg('');
    setSuccessMsg('');

    if (summaryCounts.incomplete > 0 || summaryCounts.duplicate > 0) {
      setShowIncompleteAlert(true);
      setErrorMsg(
        'কিছু পূরণকৃত সারিতে সুপারভাইজার অসম্পূর্ণ অথবা ডুপ্লিকেট সময় রয়েছে। লাল চিহ্নিত সারি ঠিক করুন অথবা ফাঁকা রাখুন।'
      );
      return;
    }

    const entries: BulkChartTripEntry[] = [];
    const submittedRowIds = new Set<string>();
    for (const sec of sections) {
      for (const row of sec.rows || []) {
        const info = rowComputation.get(row.id);
        if (!info || info.state !== 'ready') continue;
        submittedRowIds.add(row.id);
        entries.push({
          rowId: row.id,
          sectionId: sec.id,
          sectionTitle: sec.title,
          serialNo: row.serialNo,
          departureTime: row.departureTime,
          routeId: info.effRouteId,
          vehicleId: info.draft.vehicleId,
          driver: info.draft.driver,
          supervisor: info.draft.supervisor,
        });
      }
    }

    if (entries.length === 0) {
      setErrorMsg('সাবমিট করার জন্য কমপক্ষে একটি সারিতে সুপারভাইজার নির্বাচন করুন (গাড়ি নম্বর ঐচ্ছিক)।');
      return;
    }

    setSubmittingBulk(true);
    try {
      // Save template first automatically if user modified times/routes before bulk submit
      if (templateDirty) {
        const savedTmpl = await api.saveTripChartTemplate(sections);
        setMasterTemplateSections(savedTmpl.template.sections || []);
        setTemplateUpdatedAt(savedTmpl.template.updatedAt || '');
        setTemplateDirty(false);
      }

      const res = await api.createSchedulesBulkChart({
        date: targetDate,
        entries,
      });

      const createdLinks = res.createdRowLinks || {};
      const nextDrafts: Record<string, RowDraft> = { ...rowDrafts };
      if (res.createdCount > 0) {
        for (const sec of sections) {
          for (const row of sec.rows || []) {
            if (!submittedRowIds.has(row.id)) continue;
            const d = nextDrafts[row.id];
            if (!d) continue;
            const linkedId = createdLinks[row.id];
            if (linkedId) {
              nextDrafts[row.id] = { ...d, scheduleId: linkedId };
            }
          }
        }
        setRowDrafts(nextDrafts);

        // Automatically persist this date's chart snapshot so user can always find/edit/delete it by date!
        const draftsSnapshot = buildCombinedDraftSnapshot(nextDrafts, createdLinks);
        const savedDated = await api.saveTripChartForDate(targetDate, {
          title: chartTitle.trim(),
          sections,
          drafts: draftsSnapshot,
          createdCount: existingSchedules.length + res.createdCount,
        });
        setActiveSavedChart(savedDated.chart);
        setChartDirty(false);
        try {
          localStorage.removeItem(getLocalDraftStorageKey(targetDate));
        } catch {}
      }

      await Promise.all([loadDayData({ preserveEdits: true }), loadSavedChartSummaries()]);

      const dupCount = res.skippedDuplicates?.length || 0;
      const errCount = res.errors?.length || 0;
      if (res.createdCount > 0) {
        setSuccessMsg(
          `সফল! ${formatBengaliDate(targetDate)} তারিখের জন্য সিরিয়ালি ${toBengaliDigits(
            res.createdCount
          )}টি আপ ট্রিপ তৈরি ও তারিখসহ চার্ট সেভ হয়েছে${
            dupCount > 0 ? ` (${toBengaliDigits(dupCount)}টি ডুপ্লিকেট বাদ)` : ''
          }${errCount > 0 ? ` · ${toBengaliDigits(errCount)}টি ত্রুটি` : ''}।`
        );
      } else {
        setErrorMsg(
          res.errors?.[0]?.error ||
            res.skippedDuplicates?.[0]?.reason ||
            'কোনো নতুন ট্রিপ তৈরি করা যায়নি।'
        );
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'বাল্ক ট্রিপ তৈরিতে সমস্যা হয়েছে।');
    } finally {
      setSubmittingBulk(false);
    }
  };

  // Filtered sections & rows based on selectedSectionFilter and searchQuery
  const visibleSections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sections
      .filter((sec) => selectedSectionFilter === 'ALL' || sec.id === selectedSectionFilter)
      .map((sec) => {
        if (!q) return sec;
        const titleMatches = sec.title.toLowerCase().includes(q);
        if (titleMatches) return sec;
        const matchingRows = (sec.rows || []).filter((row) => {
          const info = rowComputation.get(row.id);
          const routeObj = info?.effRouteId ? routeMap.get(info.effRouteId) : undefined;
          const vehObj = info?.draft.vehicleId ? vehicleMap.get(info.draft.vehicleId) : undefined;
          return (
            row.departureTime.toLowerCase().includes(q) ||
            String(row.serialNo).includes(q) ||
            (routeObj?.name || '').toLowerCase().includes(q) ||
            (vehObj?.regNo || '').toLowerCase().includes(q) ||
            (info?.draft.supervisor || '').toLowerCase().includes(q) ||
            (info?.draft.driver || '').toLowerCase().includes(q)
          );
        });
        return { ...sec, rows: matchingRows };
      })
      .filter((sec) => !q || sec.rows.length > 0);
  }, [sections, selectedSectionFilter, searchQuery, rowComputation, routeMap, vehicleMap]);

  // Printable & Shareable A4 Excel Sheet Data (7 columns with প্রহর, NO fare/rent column)
  const printableChartData = useMemo(() => {
    const hasAnyAssigned = visibleSections.some((sec) =>
      (sec.rows || []).some((row) => {
        const info = rowComputation.get(row.id);
        return (
          info?.state === 'created' ||
          Boolean(info?.draft.vehicleId) ||
          Boolean(info?.draft.supervisor?.trim())
        );
      })
    );

    let runningSerial = 0;
    const grouped: Array<{
      sectionId: string;
      sectionTitle: string;
      rows: Array<{
        id: string;
        serialBn: string;
        prohor: string;
        timeText: string;
        vehicleNo: string;
        supervisor: string;
        driver: string;
        routeName: string;
      }>;
    }> = [];

    for (const sec of visibleSections) {
      const targetRows = (sec.rows || []).filter((row) => {
        if (!hasAnyAssigned) return true;
        const info = rowComputation.get(row.id);
        return (
          info?.state === 'created' ||
          Boolean(info?.draft.vehicleId) ||
          Boolean(info?.draft.supervisor?.trim())
        );
      });
      if (targetRows.length === 0) continue;

      grouped.push({
        sectionId: sec.id,
        sectionTitle: sec.title,
        rows: targetRows.map((row) => {
          runningSerial += 1;
          const info = rowComputation.get(row.id);
          const routeObj = info?.effRouteId ? routeMap.get(info.effRouteId) : undefined;
          const vehObj = info?.draft.vehicleId ? vehicleMap.get(info.draft.vehicleId) : undefined;
          const fallbackCreatedReg =
            info?.createdSchedule?.vehicleRegNo && info.createdSchedule.vehicleRegNo !== 'অনির্ধারিত'
              ? info.createdSchedule.vehicleRegNo
              : '';
          return {
            id: row.id,
            serialBn: toBengaliDigits(runningSerial),
            prohor: getBengaliDayPeriod(row.departureTime),
            timeText: formatTime12Hour(row.departureTime),
            vehicleNo: vehObj?.regNo || fallbackCreatedReg || 'অনির্ধারিত',
            supervisor: info?.draft.supervisor || '-',
            routeName: routeObj ? stripRouteNumberPrefix(routeObj.name) : sec.title,
            driver: info?.draft.driver?.trim() || vehObj?.driverName?.trim() || '-',
          };
        }),
      });
    }

    return {
      grouped,
      totalRows: runningSerial,
      dayNameBn: getBengaliDayName(targetDate),
      dateBn: formatBengaliDate(targetDate),
    };
  }, [visibleSections, rowComputation, routeMap, vehicleMap, targetDate]);

  const handlePrintChart = () => {
    printElementById(
      'printable-digital-trip-chart',
      `দৈনিক ট্রিপ চার্ট - ${printableChartData.dateBn}`,
      'A4'
    );
  };

  const handleDownloadChartPDF = async () => {
    setDownloadingPdf(true);
    try {
      await downloadElementAsPDF(
        'printable-digital-trip-chart',
        `Daily-Trip-Chart-${targetDate}.pdf`,
        'portrait',
        'a4'
      );
    } catch (err) {
      console.error('Digital trip chart PDF error:', err);
      printElementById(
        'printable-digital-trip-chart',
        `দৈনিক ট্রিপ চার্ট - ${printableChartData.dateBn}`,
        'A4'
      );
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleShareChart = async (format: 'png' | 'pdf' = 'png') => {
    setDownloadingPdf(true);
    setShareBanner(null);
    try {
      const file =
        format === 'pdf'
          ? await generateElementPdfFile(
              'printable-digital-trip-chart',
              `Daily-Trip-Chart-${targetDate}.pdf`,
              'portrait',
              'a4'
            )
          : await generateElementPngFile(
              'printable-digital-trip-chart',
              `Daily-Trip-Chart-${targetDate}.png`,
              'a4',
              'portrait'
            );

      const res = await shareFilesWithFallback(file, {
        title: `${companyName} — দৈনিক ট্রিপ চার্ট (${printableChartData.dateBn})`,
      });

      if (res === 'shared') {
        setShareBanner({
          msg: `ডিজিটাল ট্রিপ চার্ট (${format === 'pdf' ? 'PDF' : 'ইমেজ'}) সফলভাবে শেয়ার করা হয়েছে!`,
          waUrl: 'https://wa.me/',
          altFormat: format === 'png' ? 'pdf' : 'png',
        });
      } else if (res === 'downloaded') {
        setShareBanner({
          msg: `${file.name} ডাউনলোড হয়েছে! WhatsApp খুলে সরাসরি ${format === 'pdf' ? 'PDF' : 'ইমেজ'} ফাইলটি Attach করে পাঠান।`,
          waUrl: 'https://wa.me/',
          altFormat: format === 'png' ? 'pdf' : 'png',
        });
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'চার্টের ইমেজ বা PDF শেয়ার তৈরি করা যায়নি।');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleShareChartToGroup = async () => {
    if (sections.length === 0) {
      setErrorMsg('গ্রুপ চ্যাটে পাঠানোর মতো কোনো ট্রিপ চার্ট ডাটা নেই।');
      return;
    }
    setSharingToGroup(true);
    setErrorMsg('');
    setGroupShareSuccess('');
    try {
      const draftsSnapshot = buildCombinedDraftSnapshot();
      const chartSnapshot: SavedTripChart = {
        id: activeSavedChart?.id || `live-${targetDate}`,
        companyId: user?.companyId || '',
        date: targetDate,
        title: chartTitle.trim(),
        sections,
        drafts: draftsSnapshot,
        createdCount: existingSchedules.length,
        updatedAt: new Date().toISOString(),
        updatedBy: user?.name || '',
      };

      const rendered = await renderSavedTripChartToImageFile({
        date: targetDate,
        sections,
        savedChart: chartSnapshot,
        routes,
        vehicles,
        schedulesForDate: existingSchedules,
        companyName,
        companyLogo,
        format: groupShareFormat,
      });

      const uploadRes = await api.uploadTeamChatFile({
        fileName: rendered.fileName,
        mimeType: rendered.mimeType,
        base64Data: rendered.base64Data,
        kind: 'trip_chart_image',
        chartDate: targetDate,
      });

      const messageText =
        groupShareNote.trim() ||
        `ডিজিটাল আপ ট্রিপ চার্ট (${formatBengaliDate(targetDate)}) — ${groupShareFormat === 'jpeg' ? 'JPG' : 'PNG'} ইমেজ`;

      await sendMessage({
        text: messageText,
        priority: 'normal',
        attachment: uploadRes.attachment,
      });

      setGroupShareSuccess(
        `${formatBengaliDate(targetDate)} তারিখের ট্রিপ চার্ট (${groupShareFormat === 'jpeg' ? 'JPG' : 'PNG'}) সফলভাবে গ্রুপ চ্যাটে পাঠানো হয়েছে!`
      );
      setGroupShareNote('');
      setGroupShareModalOpen(false);
    } catch (err: any) {
      setErrorMsg(err?.message || 'গ্রুপ চ্যাটে ট্রিপ চার্টের ছবি পাঠানো যায়নি।');
    } finally {
      setSharingToGroup(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 animate-pulse">
          <div className="h-7 bg-slate-200 rounded w-1/3" />
          <div className="h-10 bg-slate-100 rounded w-full" />
          <div className="space-y-2">
            {[1, 2, 3, 4, 5].map((n) => (
              <div key={n} className="h-10 bg-slate-100 rounded w-full" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {/* Top Light Bevel Header + Primary Date & Bulk Submit Control Strip */}
      <div className="vms-bevel-card rounded-xl overflow-hidden">
        <div className="vms-bevel-header px-3 py-2 flex flex-col lg:flex-row lg:items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-white dark:bg-white/10 border border-[#b6c5d8] dark:border-white/20 shadow-2xs flex items-center justify-center shrink-0">
              <TableProperties className="w-4 h-4 text-[#0284c7] dark:text-[#5ceeff]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xs sm:text-sm font-bold leading-tight truncate text-slate-900 dark:text-white">
                ডিজিটাল আপ ট্রিপ চার্ট — মাস্টার সময়সূচি ও বাল্ক ট্রিপ তৈরি
              </h2>
              <p className="hidden sm:block text-[10.5px] text-slate-600 dark:text-[#dbeafe] leading-tight truncate">
                শুধু আপ ট্রিপ (UP) · গাড়ি ছাড়াও শুধু সুপারভাইজার দিয়ে ট্রিপ প্রস্তুত ও PDF/প্রিন্ট
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto flex-nowrap pb-0.5 shrink-0">
            <button
              type="button"
              onClick={() => handleSaveDatedChart(false)}
              disabled={savingDatedChart}
              className="min-h-[32px] px-2.5 py-1 bg-amber-500 hover:bg-amber-600 text-white rounded-lg text-[11px] font-extrabold flex items-center gap-1 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
              title="বর্তমান তারিখের সকল ডাটা স্থায়ীভাবে সেভ করুন"
            >
              <Save className="w-3.5 h-3.5" />
              <span>
                {savingDatedChart
                  ? 'সেভ...'
                  : chartDirty
                  ? 'তারিখসহ সেভ *'
                  : activeSavedChart
                  ? 'আপডেট সেভ'
                  : 'চার্ট সেভ'}
              </span>
            </button>

            <button
              type="button"
              onClick={handlePrintChart}
              className="min-h-[32px] px-2.5 py-1 bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              title="A4 এক্সেল শিট আকারে প্রিন্ট করুন"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>প্রিন্ট</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadChartPDF}
              disabled={downloadingPdf}
              className="min-h-[32px] px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
              title="A4 এক্সেল শিট PDF ডাউনলোড করুন"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{downloadingPdf ? 'PDF...' : 'PDF'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleShareChart('png')}
              disabled={downloadingPdf}
              className="min-h-[32px] px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
              title="ডিজিটাল ট্রিপ চার্টের ইমেজ বা PDF WhatsApp-এ শেয়ার করুন"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>শেয়ার</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setErrorMsg('');
                setGroupShareSuccess('');
                setGroupShareModalOpen(true);
              }}
              className="min-h-[32px] px-2.5 py-1 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              title="সরাসরি গ্রুপ চ্যাটে ট্রিপ চার্টের JPG বা PNG ছবি পাঠান (PDF নয়)"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>গ্রুপে ছবি</span>
            </button>

            {onNavigateTo && (
              <button
                type="button"
                onClick={() => onNavigateTo('daily_schedules')}
                className="min-h-[32px] px-2.5 py-1 bg-[#1e40af] hover:bg-[#1e3a8a] text-white rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                <CalendarDays className="w-3.5 h-3.5" />
                <span>ট্রিপ লগ</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleBulkSubmit}
              disabled={submittingBulk || summaryCounts.ready === 0}
              className="min-h-[32px] px-2.5 py-1 bg-[#0284c7] hover:bg-[#0369a1] text-white rounded-lg text-[11px] font-extrabold flex items-center gap-1 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {submittingBulk
                  ? 'তৈরি হচ্ছে...'
                  : `ট্রিপ তৈরি (${toBengaliDigits(summaryCounts.ready)})`}
              </span>
            </button>
          </div>
        </div>

        {/* Compact Operational Date + 3-Tab Quick Bar + Tight Control Grid */}
        <div className="p-2 bg-[#f8fafc] dark:bg-[#070d18] border-b border-slate-200 dark:border-[#1e3358] space-y-1.5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-1.5">
            {/* Row 1 (Date) + Row 2 (Tomorrow / Today / Yesterday's Vehicles 3-Tab Bar) */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 w-full lg:w-auto">
              {/* Line 1: Date Picker Strip */}
              <div className="flex items-center justify-between gap-2 vms-bevel-btn vms-glow-blue rounded-lg px-2.5 h-8 w-full sm:w-auto shrink-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Calendar className="w-3.5 h-3.5 text-[#1d63ff] dark:text-[#2b95ff] shrink-0" />
                  <span className="text-[11px] font-bold vms-neon-label whitespace-nowrap">তারিখ:</span>
                  <DateInput
                    value={targetDate}
                    onChange={(e) => setTargetDate(e.target.value)}
                    className="text-xs font-extrabold text-[#1e3a8a] dark:text-white bg-transparent outline-none font-mono tabular-nums"
                  />
                </div>
                <span className="text-[10.5px] font-bold text-[#0091d5] dark:text-[#00f0ff] whitespace-nowrap">
                  {getBengaliDayName(targetDate)}
                </span>
              </div>

              {/* Line 2: 3 Tabs — আগামীকাল / আজ / গতকালের গাড়ি */}
              <div className="grid grid-cols-3 sm:inline-flex items-center gap-1 p-0.5 rounded-lg vms-tab-group w-full sm:w-auto shrink-0">
                <button
                  type="button"
                  onClick={() => setTargetDate(tomorrowDate)}
                  className={`h-7 px-2 rounded-md text-[11px] font-bold cursor-pointer transition-all whitespace-nowrap text-center ${
                    targetDate === tomorrowDate ? 'vms-tab-selected vms-glow-blue' : 'vms-tab-idle vms-glow-blue'
                  }`}
                >
                  <span className="vms-neon-label">আগামীকাল</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTargetDate(todayDate)}
                  className={`h-7 px-2 rounded-md text-[11px] font-bold cursor-pointer transition-all whitespace-nowrap text-center ${
                    targetDate === todayDate ? 'vms-tab-selected vms-glow-cyan' : 'vms-tab-idle vms-glow-cyan'
                  }`}
                >
                  <span className="vms-neon-label">আজ</span>
                </button>
                <button
                  type="button"
                  onClick={handleFillFromPreviousDay}
                  disabled={fillingYesterday || loadingDaySchedules}
                  className="h-7 px-1.5 rounded-md text-[10.5px] sm:text-[11px] font-bold cursor-pointer transition-all whitespace-nowrap vms-tab-idle vms-glow-emerald inline-flex items-center justify-center gap-1 disabled:opacity-50"
                  title="গতকালের আপ ট্রিপ অনুযায়ী ফাঁকা সারিতে গাড়ি ও সুপারভাইজার বসিয়ে নিন"
                >
                  <Copy className="w-3 h-3 text-[#1d63ff] dark:text-[#00ff7f] shrink-0" />
                  <span className="truncate vms-neon-label">{fillingYesterday ? 'আনা হচ্ছে...' : 'গতকালের গাড়ি'}</span>
                </button>
              </div>
            </div>

            {/* Rows 3-5: Compact Section Filter, Search, Template Edit, New Section, Title & Save */}
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-1.5 w-full lg:w-auto">
              {/* Row 3: Route Filter + Search */}
              <div className="grid grid-cols-2 sm:flex items-center gap-1.5">
                <select
                  value={selectedSectionFilter}
                  onChange={(e) => setSelectedSectionFilter(e.target.value)}
                  className="h-8 px-2 bg-white dark:bg-[#0b1424] border border-slate-200 dark:border-[#1e3358] rounded-lg text-[11px] font-bold text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8] w-full sm:w-auto min-w-0"
                >
                  <option value="ALL">সকল রুট ({toBengaliDigits(sections.length)})</option>
                  {sections.map((sec) => (
                    <option key={sec.id} value={sec.id}>
                      {sec.title} ({toBengaliDigits(sec.rows.length)})
                    </option>
                  ))}
                </select>

                <div className="relative min-w-0">
                  <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-300 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="সময় / গাড়ি / সুভা..."
                    className="h-8 pl-6 pr-2 bg-white dark:bg-[#0b1424] border border-slate-200 dark:border-[#1e3358] rounded-lg text-[11px] font-medium text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8] w-full sm:w-36"
                  />
                </div>
              </div>

              {/* Row 4: Template Edit + New Section */}
              <div className="grid grid-cols-2 sm:flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setEditTemplateMode((v) => !v)}
                  className={`h-8 px-2.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                    editTemplateMode
                      ? 'vms-tab-selected vms-glow-amber'
                      : 'vms-bevel-btn vms-glow-amber'
                  }`}
                >
                  <Edit3 className="w-3.5 h-3.5 text-[#d97706] dark:text-[#ffd000] shrink-0" />
                  <span className="truncate vms-neon-label">{editTemplateMode ? 'এডিট চালু' : 'টেমপ্লেট এডিট'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setNewSectionRouteId(upRoutes[0]?.id || '');
                    setNewSectionModalOpen(true);
                  }}
                  className="h-8 px-2.5 vms-bevel-btn vms-glow-blue rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5 text-[#1d63ff] dark:text-[#2b95ff] shrink-0" />
                  <span className="vms-neon-label">নতুন সেকশন</span>
                </button>
              </div>

              {/* Row 5: Chart Title + Save Template */}
              <div className="grid grid-cols-[1fr_auto] sm:flex items-center gap-1.5">
                <input
                  type="text"
                  value={chartTitle}
                  onChange={(e) => {
                    setChartTitle(e.target.value);
                    setChartDirty(true);
                  }}
                  placeholder="চার্টের শিরোনাম/নোট..."
                  className="h-8 px-2.5 bg-white dark:bg-[#0b1424] border border-slate-200 dark:border-[#1e3358] rounded-lg text-[11px] font-medium text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8] w-full sm:w-40 min-w-0"
                />

                <button
                  type="button"
                  onClick={handleSaveTemplate}
                  disabled={savingTemplate}
                  className={`h-8 px-2.5 rounded-lg text-[11px] font-extrabold flex items-center justify-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                    templateDirty
                      ? 'vms-tab-selected vms-glow-emerald'
                      : 'vms-bevel-btn vms-glow-blue'
                  }`}
                >
                  <Save className="w-3.5 h-3.5 text-[#00a854] dark:text-[#00ff7f] shrink-0" />
                  <span className="vms-neon-label">
                    {savingTemplate
                      ? 'সেভ...'
                      : templateDirty
                      ? 'টেমপ্লেট সেভ *'
                      : 'টেমপ্লেট সংরক্ষণ'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Ultra-Compact Status Strip */}
        <div className="px-2.5 py-1.5 bg-white dark:bg-[#0b1424] flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10.5px] text-slate-700 dark:text-slate-200 font-semibold leading-snug">
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 tabular-nums">
            <span className="text-slate-900 dark:text-white font-bold">
              {formatBengaliDate(targetDate)} ({getBengaliDayName(targetDate)})
            </span>
            <span className="text-slate-300 dark:text-slate-600">·</span>
            {activeSavedChart ? (
              <span className="text-[#00a854] dark:text-[#00ff7f] font-bold">
                সংরক্ষিত ✓
              </span>
            ) : (
              <span className="text-[#d97706] dark:text-[#ffd000] font-bold">
                অসংরক্ষিত
              </span>
            )}
            <span className="text-slate-300 dark:text-slate-600">·</span>
            <span>স্লট: {toBengaliDigits(summaryCounts.total)}</span>
            <span className="text-slate-300 dark:text-slate-600">·</span>
            <span className="text-[#1d63ff] dark:text-[#2b95ff] font-bold">
              প্রস্তুত: {toBengaliDigits(summaryCounts.ready)}
            </span>
            <span className="text-slate-300 dark:text-slate-600">·</span>
            <span className="text-[#00a854] dark:text-[#00ff7f] font-bold">
              তৈরি: {toBengaliDigits(summaryCounts.created)}
            </span>
            <span className="text-slate-300 dark:text-slate-600">·</span>
            <span className="text-slate-500 dark:text-slate-400">
              ফাঁকা: {toBengaliDigits(summaryCounts.empty)}
            </span>
            <span className="text-slate-300 dark:text-slate-600">·</span>
            <span className="text-[#00a854] dark:text-[#00ff7f] font-bold">
              এভেইলেবল: {toBengaliDigits(Math.max(0, vehicles.length - nightHoldVehicleIds.size))}
            </span>
            <span className="text-slate-300 dark:text-slate-600">·</span>
            <span className="text-[#d97706] dark:text-[#ffd000] font-bold">
              হোল্ড: {toBengaliDigits(nightHoldVehicleIds.size)}
            </span>
            {summaryCounts.incomplete + summaryCounts.duplicate > 0 && (
              <>
                <span className="text-slate-300 dark:text-slate-600">·</span>
                <span className="text-red-600 dark:text-[#ff4769] font-bold">
                  সতর্কতা: {toBengaliDigits(summaryCounts.incomplete + summaryCounts.duplicate)}
                </span>
              </>
            )}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
            {activeSavedChart?.updatedAt
              ? `সেভ: ${formatBengaliDate(activeSavedChart.updatedAt)} ${formatTime12Hour(
                  activeSavedChart.updatedAt
                )}`
              : templateUpdatedAt
              ? `টেমপ্লেট: ${formatBengaliDate(templateUpdatedAt)} ${formatTime12Hour(
                  templateUpdatedAt
                )}`
              : ''}
          </div>
        </div>
      </div>

      {/* Saved Date-Wise Charts Discovery Panel */}
      <div className="bg-white dark:bg-[#0d182b] border border-slate-200 dark:border-[#1e3358] rounded-xl overflow-hidden shadow-2xs print:hidden">
        <div className="px-2.5 py-1.5 bg-[#f8fafc] dark:bg-[#070d18] border-b border-slate-200 dark:border-[#1e3358] flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
          <button
            type="button"
            onClick={() => setSavedListExpanded((v) => !v)}
            className="no-bevel flex items-center gap-1.5 text-left cursor-pointer"
          >
            <FolderOpen className="w-4 h-4 text-[#1d63ff] dark:text-[#2b95ff] shrink-0" />
            <span className="text-xs font-extrabold text-[#1e3a8a] dark:text-white">
              তারিখ অনুযায়ী সংরক্ষিত চার্ট তালিকা ({toBengaliDigits(savedChartSummaries.length)})
            </span>
            {savedListExpanded ? (
              <ChevronUp className="w-3.5 h-3.5 text-slate-500 dark:text-slate-300" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-500 dark:text-slate-300" />
            )}
          </button>

          <div className="grid grid-cols-[1fr_auto] sm:flex items-center gap-1.5 w-full sm:w-auto">
            {savedListExpanded && savedChartSummaries.length > 0 ? (
              <div className="relative min-w-0">
                <Search className="w-3 h-3 text-slate-400 dark:text-slate-300 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={savedListQuery}
                  onChange={(e) => setSavedListQuery(e.target.value)}
                  placeholder="তারিখ বা শিরোনাম..."
                  className="h-7 pl-6 pr-2 bg-white dark:bg-[#0b1424] border border-slate-200 dark:border-[#1e3358] rounded-md text-[11px] font-medium text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8] w-full sm:w-40"
                />
              </div>
            ) : (
              <div className="sm:hidden" />
            )}
            <button
              type="button"
              onClick={() => handleSaveDatedChart(false)}
              disabled={savingDatedChart}
              className="h-7 px-2.5 bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-md text-[10.5px] font-bold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <Save className="w-3 h-3 shrink-0" />
              <span>বর্তমান ({formatBengaliDate(targetDate)}) সেভ</span>
            </button>
          </div>
        </div>

        {savedListExpanded && (
          savedChartSummaries.length === 0 ? (
            <div className="px-4 py-3 text-xs text-slate-500 font-medium">
              এখনো কোনো তারিখের চার্ট সেভ করা হয়নি। উপরে গাড়ি বা সুপারভাইজার দিয়ে &ldquo;তারিখসহ চার্ট সেভ&rdquo; বা &ldquo;সব প্রস্তুত ট্রিপ তৈরি করুন&rdquo; চাপলে তারিখ অনুযায়ী এখানে তালিকা দেখা যাবে।
            </div>
          ) : (
            <div className="overflow-x-auto max-h-64 overflow-y-auto">
              <table className="w-full border-collapse text-left">
                <thead className="sticky top-0 z-10 bg-[#eff6ff] border-b border-slate-200 text-[10.5px] font-extrabold text-[#1e3a8a]">
                  <tr>
                    <th className="py-1.5 px-2 border-r border-slate-200">তারিখ ও বার</th>
                    <th className="py-1.5 px-2 border-r border-slate-200">বিবরণ</th>
                    <th className="py-1.5 px-2 border-r border-slate-200 text-center">এন্ট্রি / ট্রিপ</th>
                    <th className="py-1.5 px-2 border-r border-slate-200">সর্বশেষ আপডেট</th>
                    <th className="py-1.5 px-1.5 text-center w-[76px]">অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody>
                  {savedChartSummaries
                    .filter((item) => {
                      const q = savedListQuery.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        item.date.toLowerCase().includes(q) ||
                        formatBengaliDate(item.date).toLowerCase().includes(q) ||
                        getBengaliDayName(item.date).toLowerCase().includes(q) ||
                        (item.title || '').toLowerCase().includes(q)
                      );
                    })
                    .map((item) => {
                      const isCurrent = item.date === targetDate;
                      return (
                        <tr
                          key={item.date}
                          className={`border-b border-slate-100 last:border-b-0 text-xs transition-colors ${
                            isCurrent ? 'bg-[#eff6ff]' : 'hover:bg-[#f8fafc]'
                          }`}
                        >
                          {/* 1. তারিখ / বার / খোলা আছে (৩ লাইন) */}
                          <td className="py-1.5 px-2 border-r border-slate-100 align-middle whitespace-nowrap">
                            <div className="font-extrabold text-slate-900 text-[11px] leading-tight">
                              {formatBengaliDate(item.date)}
                            </div>
                            <div className="text-[10px] font-semibold text-slate-600 leading-tight mt-0.5">
                              {getBengaliDayName(item.date)}
                            </div>
                            {isCurrent && (
                              <span className="inline-block mt-0.5 px-1.5 py-0 vms-info-chip text-[9.5px] font-extrabold leading-tight">
                                খোলা আছে
                              </span>
                            )}
                          </td>

                          {/* 2. চার্টের বিবরণ */}
                          <td className="py-1.5 px-2 border-r border-slate-100 align-middle text-slate-700 font-semibold">
                            <div className="text-[11px] font-bold leading-tight">
                              {item.title || (item.hasSavedChart ? 'সংরক্ষিত ডিজিটাল চার্ট' : 'তৈরিকৃত আপ ট্রিপ')}
                            </div>
                            <div className="text-[10px] text-slate-500 mt-0.5 leading-tight tabular-nums">
                              ({toBengaliDigits(item.totalSlots)} স্লট)
                            </div>
                          </td>

                          {/* 3. এন্ট্রি / ট্রিপ */}
                          <td className="py-1.5 px-2 border-r border-slate-100 text-center align-middle tabular-nums font-bold whitespace-nowrap">
                            <div className="text-[10.5px] text-[#1d63ff] dark:text-[#2b95ff] leading-tight">
                              এন্ট্রি: {toBengaliDigits(item.filledCount)}
                            </div>
                            <div className="text-[10.5px] text-[#00a854] dark:text-[#00ff7f] leading-tight mt-0.5">
                              ট্রিপ: {toBengaliDigits(item.createdCount)}
                            </div>
                          </td>

                          {/* 4. সর্বশেষ আপডেট (তারিখ / সময় / নাম - ৩ লাইন) */}
                          <td className="py-1.5 px-2 border-r border-slate-100 align-middle text-[10.5px] text-slate-600 tabular-nums whitespace-nowrap">
                            <div className="font-bold text-slate-800 leading-tight">
                              {item.updatedAt ? formatBengaliDate(item.updatedAt) : '-'}
                            </div>
                            {item.updatedAt && (
                              <div className="text-[10px] font-semibold text-slate-600 leading-tight mt-0.5">
                                {formatTime12Hour(item.updatedAt)}
                              </div>
                            )}
                            {item.updatedBy && (
                              <div className="text-[10px] font-bold text-[#0091d5] dark:text-[#00f0ff] leading-tight mt-0.5 truncate max-w-[100px]">
                                {item.updatedBy}
                              </div>
                            )}
                          </td>

                          {/* 5. অ্যাকশন (৩ লাইনে বাটন: খুলুন / এডিট / ডিলিট) */}
                          <td className="py-1.5 px-1.5 text-center align-middle w-[76px]">
                            <div className="flex flex-col items-stretch gap-1 w-full">
                              <button
                                type="button"
                                onClick={() => setTargetDate(item.date)}
                                className={`w-full px-1.5 py-0.5 rounded text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer leading-tight ${
                                  isCurrent
                                    ? 'bg-[#1d4ed8] text-white'
                                    : 'bg-[#eff6ff] hover:bg-[#dbeafe] text-[#1e3a8a]'
                                }`}
                                title="এই তারিখের চার্ট খুলুন"
                              >
                                <FolderOpen className="w-2.5 h-2.5 shrink-0" />
                                <span>খুলুন</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setTargetDate(item.date);
                                  setEditTemplateMode(true);
                                }}
                                className="w-full px-1.5 py-0.5 rounded bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer leading-tight"
                                title="এই তারিখের চার্ট এডিট করুন"
                              >
                                <Edit3 className="w-2.5 h-2.5 shrink-0" />
                                <span>এডিট</span>
                              </button>
                              {canDeleteTrips && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeleteChartModal({
                                      summary: item,
                                      deleteSchedules: false,
                                    })
                                  }
                                  className="w-full px-1.5 py-0.5 rounded bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer leading-tight"
                                  title="এই তারিখের চার্ট ডিলিট করুন"
                                >
                                  <Trash2 className="w-2.5 h-2.5 shrink-0" />
                                  <span>ডিলিট</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          )
        )}
      </div>

      {/* Feedback Alerts */}
      {groupShareSuccess && (
        <div className="p-3 bg-teal-50 dark:bg-teal-950/35 text-teal-900 dark:text-teal-200 rounded-xl text-xs font-bold border border-teal-200 dark:border-teal-700/50 flex flex-wrap items-center justify-between gap-2 print:hidden">
          <div className="flex items-center gap-2">
            <ImageIcon className="w-4 h-4 shrink-0 text-teal-600 dark:text-[#00ff88]" />
            <span>{groupShareSuccess}</span>
          </div>
          <div className="flex items-center gap-2">
            {onNavigateTo && (
              <button
                type="button"
                onClick={() => onNavigateTo('team_messaging')}
                className="px-2.5 py-1 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>গ্রুপ মেসেজে দেখুন</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setGroupShareSuccess('')}
              className="p-1 text-slate-500 hover:text-slate-800 dark:text-slate-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {shareBanner && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-900 dark:text-emerald-200 rounded-xl text-xs font-bold border border-emerald-200 dark:border-emerald-700/50 flex flex-wrap items-center justify-between gap-2 print:hidden">
          <div className="flex items-center gap-2">
            <Share2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-[#00ff88]" />
            <span>{shareBanner.msg}</span>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {shareBanner.altFormat && (
              <button
                type="button"
                onClick={() => handleShareChart(shareBanner.altFormat)}
                disabled={downloadingPdf}
                className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{shareBanner.altFormat === 'pdf' ? 'PDF শেয়ার' : 'ইমেজ শেয়ার'}</span>
              </button>
            )}
            <a
              href={shareBanner.waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>WhatsApp খুলুন</span>
            </a>
            <button
              type="button"
              onClick={() => setShareBanner(null)}
              className="p-1 text-slate-500 hover:text-slate-800 dark:text-slate-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {successMsg && (
        <div className="p-3 bg-[#eff6ff] text-[#1e3a8a] rounded-xl text-xs font-bold border border-[#bfdbfe] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4 shrink-0 text-[#1d4ed8]" />
            <span>{successMsg}</span>
          </div>
          {onNavigateTo && (
            <button
              type="button"
              onClick={() => onNavigateTo('daily_schedules')}
              className="px-2.5 py-1 bg-[#1d4ed8] text-white rounded-md text-[11px] font-bold cursor-pointer shrink-0"
            >
              ট্রিপ লগে যান
            </button>
          )}
        </div>
      )}

      {errorMsg && (
        <div className="p-3 bg-red-50 text-red-700 rounded-xl text-xs font-bold border border-red-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {upRoutes.length === 0 && (
        <div className="p-3 bg-amber-50 text-amber-900 rounded-xl text-xs font-bold border border-amber-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
          <span>
            কোনো সক্রিয় আপ রুট (UP Route) পাওয়া যায়নি। গাড়ি ভাড়া ও রুট যুক্ত করতে ম্যানেজার প্যানেল থেকে আপ রুট তৈরি করুন।
          </span>
        </div>
      )}

      {/* Empty State if zero sections */}
      {visibleSections.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
          <TableProperties className="w-10 h-10 text-slate-300 mx-auto" />
          <div className="text-sm font-bold text-slate-800">
            {searchQuery.trim()
              ? 'সার্চ অনুযায়ী কোনো সারি পাওয়া যায়নি'
              : 'এখনো কোনো ডিজিটাল ট্রিপ চার্ট সেকশন তৈরি হয়নি'}
          </div>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {searchQuery.trim()
              ? 'অন্য কোনো সময়, গাড়ি নম্বর বা সুপারভাইজার দিয়ে খুঁজুন অথবা সার্চ খালি করুন।'
              : 'রুট বা টার্মিনাল অনুযায়ী একটি নতুন সময়সূচি সেকশন তৈরি করে দ্রুত ডিজিটাল ট্রিপ চার্ট শুরু করুন।'}
          </p>
          {!searchQuery.trim() && (
            <button
              type="button"
              onClick={() => setNewSectionModalOpen(true)}
              className="px-4 py-2 bg-[#1d4ed8] text-white rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>প্রথম সেকশন তৈরি করুন</span>
            </button>
          )}
        </div>
      ) : (
        /* Collapsible Route Section Drawers */
        <div className="space-y-2">
          <div className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl flex items-center justify-between gap-2 flex-nowrap overflow-x-auto">
            <span className="text-xs font-extrabold text-[#1e3a8a] whitespace-nowrap shrink-0">
              রুট ভিত্তিক আপ ট্রিপ সেকশন ({toBengaliDigits(visibleSections.length)} টি)
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setCollapsedSectionIds({})}
                className="px-2 py-0.5 rounded bg-[#eff6ff] hover:bg-[#dbeafe] text-[#1d4ed8] text-[10px] font-bold whitespace-nowrap cursor-pointer"
              >
                সব খুলুন
              </button>
              <button
                type="button"
                onClick={() => {
                  const next: Record<string, boolean> = {};
                  visibleSections.forEach((s) => {
                    next[s.id] = true;
                  });
                  setCollapsedSectionIds(next);
                }}
                className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold whitespace-nowrap cursor-pointer"
              >
                সব বন্ধ করুন
              </button>
            </div>
          </div>

          {visibleSections.map((sec) => {
            const defaultRoute = sec.defaultRouteId ? routeMap.get(sec.defaultRouteId) : undefined;
            const secReadyCount = (sec.rows || []).filter(
              (r) => rowComputation.get(r.id)?.state === 'ready'
            ).length;
            const secCreatedCount = (sec.rows || []).filter(
              (r) => rowComputation.get(r.id)?.state === 'created'
            ).length;
            const isSecOpen = !collapsedSectionIds[sec.id];

            return (
              <div
                key={sec.id}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden"
              >
                {/* Section Header Strip (Collapsible Route Drawer) */}
                <div className="px-2.5 py-1.5 bg-[#eff6ff] border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedSectionIds((prev) => ({
                          ...prev,
                          [sec.id]: isSecOpen,
                        }))
                      }
                      className="p-1 rounded-md bg-white/80 hover:bg-white border border-[#bfdbfe] text-[#1d4ed8] cursor-pointer shrink-0"
                      title={isSecOpen ? 'ড্রয়ার বন্ধ করুন' : 'ড্রয়ার খুলুন'}
                    >
                      {isSecOpen ? (
                        <ChevronDown className="w-4 h-4" />
                      ) : (
                        <ChevronRight className="w-4 h-4" />
                      )}
                    </button>

                    {editTemplateMode ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={sec.title}
                          onChange={(e) =>
                            handleUpdateSectionMeta(sec.id, { title: e.target.value })
                          }
                          placeholder="সেকশন শিরোনাম (যেমন: মাদারীপুর থেকে গুলিস্তান)"
                          className="px-2.5 py-1 bg-white border border-[#93c5fd] rounded-md text-xs font-extrabold text-[#1e3a8a] outline-none focus:ring-2 focus:ring-[#1d4ed8] w-60"
                        />
                        <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-md px-2 py-1">
                          <Phone className="w-3 h-3 text-slate-400" />
                          <input
                            type="text"
                            value={sec.contactPhone || ''}
                            onChange={(e) =>
                              handleUpdateSectionMeta(sec.id, { contactPhone: e.target.value })
                            }
                            placeholder="ফোন (ঐচ্ছিক)"
                            className="text-[11px] font-mono font-bold text-slate-800 outline-none w-28"
                          />
                        </div>
                        <select
                          value={sec.defaultRouteId || ''}
                          onChange={(e) =>
                            handleUpdateSectionMeta(sec.id, { defaultRouteId: e.target.value })
                          }
                          className="px-2 py-1 bg-white border border-slate-200 rounded-md text-[11px] font-bold text-slate-800 outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                        >
                          <option value="">ডিফল্ট আপ রুট নির্বাচন</option>
                          {upRoutes.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.routeNumber ? `রুট #${toBengaliDigits(r.routeNumber)} · ` : ''}
                              {stripRouteNumberPrefix(r.name)} (ভাড়া {formatTaka(r.baseFare || 0)})
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedSectionIds((prev) => ({
                            ...prev,
                            [sec.id]: isSecOpen,
                          }))
                        }
                        className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0 text-left cursor-pointer"
                      >
                        <h3 className="text-xs sm:text-sm font-extrabold text-[#1e3a8a]">
                          {sec.title}
                        </h3>
                        {sec.contactPhone && (
                          <span className="text-[11px] font-mono font-bold text-slate-700">
                            · {sec.contactPhone}
                          </span>
                        )}
                        {defaultRoute && (
                          <span className="text-[11px] font-semibold text-slate-600">
                            · {defaultRoute.routeNumber ? `রুট #${toBengaliDigits(defaultRoute.routeNumber)} ` : ''}
                            ({stripRouteNumberPrefix(defaultRoute.name)})
                          </span>
                        )}
                      </button>
                    )}
                  </div>

                  {/* Section Summary & Quick Slot Tools */}
                  <div className="flex items-center gap-1.5 overflow-x-auto flex-nowrap shrink-0">
                    <span className="text-[11px] font-bold text-slate-600 tabular-nums whitespace-nowrap shrink-0">
                      স্লট: {toBengaliDigits(sec.rows.length)} · তৈরি:{' '}
                      <span className="text-emerald-700">{toBengaliDigits(secCreatedCount)}</span> ·
                      প্রস্তুত:{' '}
                      <span className="text-[#1d4ed8]">{toBengaliDigits(secReadyCount)}</span>
                    </span>

                    <button
                      type="button"
                      onClick={() => handleAddRowToSection(sec.id)}
                      className="px-2 py-1 bg-[#1d4ed8] hover:bg-[#1e40af] text-white border border-[#1e40af] rounded-md text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3 h-3" />
                      <span>+ সারি</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setSlotGenModal({
                          sectionId: sec.id,
                          startTime:
                            sec.rows.length > 0
                              ? addMinutesToTime12h(sec.rows[sec.rows.length - 1].departureTime, 20)
                              : '04:30 AM',
                          count: 10,
                          intervalMinutes: 20,
                          mode: sec.rows.length === 0 ? 'replace' : 'append',
                        })
                      }
                      className="px-2 py-1 bg-[#1e3a8a] hover:bg-[#1e40af] text-white border border-[#1e40af] rounded-md text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>একাধিক স্লট</span>
                    </button>

                    {editTemplateMode && sections.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleDeleteSection(sec.id)}
                        className="px-2 py-1 bg-white hover:bg-red-50 text-red-600 border border-red-200 rounded-md text-[11px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                        title="সেকশন মুছুন"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Dense Spreadsheet Table (38px-42px rows, crisp 1px borders, NO Night Hold column) */}
                {isSecOpen && (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="bg-[#f8fafc] border-b border-slate-200 text-[11px] font-extrabold text-slate-700">
                        <th className="py-1.5 px-2 border-r border-slate-200 w-12 text-center">
                          ক্রম
                        </th>
                        <th className="py-1.5 px-2 border-r border-slate-200 w-32">
                          সময়
                        </th>
                        <th className="py-1.5 px-2 border-r border-slate-200 min-w-[155px]">
                          গাড়ি নাম্বার
                        </th>
                        <th className="py-1.5 px-2 border-r border-slate-200 min-w-[140px]">
                          সুপারভাইজার
                        </th>
                        <th className="py-1.5 px-2 border-r border-slate-200 min-w-[160px]">
                          রুটের নাম
                        </th>
                        <th className="py-1.5 px-2 border-r border-slate-200 min-w-[130px]">
                          ড্রাইভার
                        </th>
                        <th className="py-1.5 px-2 min-w-[135px]">অবস্থা</th>
                        {editTemplateMode && (
                          <th className="py-1.5 px-2 border-l border-slate-200 w-24 text-center">
                            সারি নিয়ন্ত্রণ
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {(sec.rows || []).map((row, idx) => {
                        const info = rowComputation.get(row.id);
                        const state = info?.state || 'empty';
                        const isCreated = state === 'created';
                        const isRowEditing = Boolean(editingRowIds[row.id]);
                        const fieldsLocked = isCreated && !isRowEditing;
                        const isDuplicate = state === 'duplicate';
                        const isIncomplete = state === 'incomplete';
                        const isReady = state === 'ready';

                        const draft = info?.draft || { vehicleId: '', driver: '', supervisor: '' };
                        const rowBg = isRowEditing
                          ? 'bg-amber-50/80'
                          : isCreated
                          ? 'bg-[#eff6ff]/65'
                          : isDuplicate || (showIncompleteAlert && isIncomplete)
                          ? 'bg-red-50/75'
                          : isReady
                          ? 'bg-emerald-50/35'
                          : idx % 2 === 1
                          ? 'bg-[#f8fafc]/60'
                          : 'bg-white';

                        const currentDriverKnown = drivers.some(
                          (d) => d.name.trim() === draft.driver.trim()
                        );

                        return (
                          <tr
                            key={row.id}
                            className={`${rowBg} border-b border-slate-200 last:border-b-0 text-xs transition-colors`}
                          >
                            {/* 1. Serial No */}
                            <td className="py-1.5 px-2.5 border-r border-slate-200 text-center font-mono font-extrabold tabular-nums text-slate-800">
                              {toBengaliDigits(row.serialNo)}
                            </td>

                            {/* 2. Departure Time (Digital Clock Cell) */}
                            <td className="py-1.5 px-2 border-r border-slate-200">
                              <DigitalClockPicker
                                compact
                                disabled={fieldsLocked}
                                value={row.departureTime}
                                onChange={(newTime) =>
                                  handleUpdateRow(sec.id, row.id, { departureTime: newTime })
                                }
                              />
                            </td>

                            {/* 3. Vehicle No (Triggers Driver Auto-Fill) */}
                            <td className="py-1.5 px-2 border-r border-slate-200">
                              <div className="flex items-center gap-1.5">
                                <select
                                  disabled={fieldsLocked}
                                  value={draft.vehicleId}
                                  onChange={(e) =>
                                    updateRowDraft(row.id, { vehicleId: e.target.value })
                                  }
                                  className={`w-full min-h-[34px] px-2 py-1 bg-white border rounded-md text-xs font-bold outline-none focus:ring-2 focus:ring-[#1d4ed8] disabled:bg-slate-100 disabled:text-slate-700 ${
                                    isDuplicate || (showIncompleteAlert && isIncomplete && !draft.vehicleId)
                                      ? 'border-red-400 text-red-900'
                                      : 'border-slate-200 text-slate-900'
                                  }`}
                                >
                                  <option value="">-- গাড়ি পরে যুক্ত হবে --</option>
                                  {orderedVehiclesForSelect.map((v) => {
                                    const isHold = nightHoldVehicleIds.has(v.id);
                                    return (
                                      <option
                                        key={v.id}
                                        value={v.id}
                                        disabled={isHold && draft.vehicleId !== v.id}
                                      >
                                        {isHold
                                          ? `${v.regNo} — নাইট হোল্ড`
                                          : `${v.regNo} (${toBengaliDigits(v.seatCapacity)} সিট)`}
                                      </option>
                                    );
                                  })}
                                </select>
                                {info?.tripSeqLabel && (
                                  <span className="text-[10px] font-extrabold text-[#1d4ed8] whitespace-nowrap shrink-0">
                                    · {info.tripSeqLabel}
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* 4. Supervisor */}
                            <td className="py-1.5 px-2 border-r border-slate-200">
                              <select
                                disabled={fieldsLocked}
                                value={draft.supervisor}
                                onChange={(e) =>
                                  updateRowDraft(row.id, { supervisor: e.target.value })
                                }
                                className={`w-full min-h-[34px] px-2 py-1 bg-white border rounded-md text-xs font-bold outline-none focus:ring-2 focus:ring-[#1d4ed8] disabled:bg-slate-100 disabled:text-slate-700 ${
                                  showIncompleteAlert && isIncomplete && !draft.supervisor
                                    ? 'border-red-400 text-red-900'
                                    : 'border-slate-200 text-slate-900'
                                }`}
                              >
                                <option value="">-- সুপারভাইজার --</option>
                                {draft.supervisor &&
                                  !supervisors.some((s) => s.name === draft.supervisor) && (
                                    <option value={draft.supervisor}>{draft.supervisor}</option>
                                  )}
                                {supervisors.map((s) => (
                                  <option key={s.id} value={s.name}>
                                    {s.name}
                                  </option>
                                ))}
                              </select>
                            </td>

                            {/* 5. UP Route Name (Without Vehicle Rent) */}
                            <td className="py-1.5 px-2 border-r border-slate-200">
                              <select
                                disabled={fieldsLocked}
                                value={info?.effRouteId || ''}
                                onChange={(e) =>
                                  handleUpdateRow(sec.id, row.id, { routeId: e.target.value })
                                }
                                className="w-full min-h-[34px] px-2 py-1 bg-white border border-slate-200 rounded-md text-xs font-bold text-slate-900 outline-none focus:ring-2 focus:ring-[#1d4ed8] disabled:bg-slate-100 disabled:text-slate-700"
                              >
                                {upRoutes.length === 0 && <option value="">আপ রুট নেই</option>}
                                {upRoutes.map((r) => (
                                  <option key={r.id} value={r.id}>
                                    {r.routeNumber ? `#${toBengaliDigits(r.routeNumber)} · ` : ''}
                                    {stripRouteNumberPrefix(r.name)}
                                  </option>
                                ))}
                              </select>
                            </td>

                            {/* 6. Driver (Auto-Populated from Selected Vehicle, Editable) */}
                            <td className="py-1.5 px-2 border-r border-slate-200">
                              <select
                                disabled={fieldsLocked}
                                value={draft.driver}
                                onChange={(e) => updateRowDraft(row.id, { driver: e.target.value })}
                                className="w-full min-h-[34px] px-2 py-1 bg-white border border-slate-200 rounded-md text-xs font-bold text-slate-900 outline-none focus:ring-2 focus:ring-[#1d4ed8] disabled:bg-slate-100 disabled:text-slate-700"
                              >
                                <option value="">-- ড্রাইভার (অটো) --</option>
                                {draft.driver && !currentDriverKnown && (
                                  <option value={draft.driver}>{draft.driver} (গাড়ি থেকে)</option>
                                )}
                                {drivers.map((d) => (
                                  <option key={d.id} value={d.name}>
                                    {d.name}
                                  </option>
                                ))}
                              </select>
                            </td>

                            {/* 7. Status & Row Edit/Delete Action Cell */}
                            <td className="py-1.5 px-2.5 text-[11px] font-bold">
                              <div className="flex items-center justify-between gap-1.5">
                                {isCreated && info?.createdSchedule ? (
                                  isRowEditing ? (
                                    <div className="flex items-center gap-1 w-full">
                                      <button
                                        type="button"
                                        disabled={savingRowId === row.id}
                                        onClick={() =>
                                          handleSaveEditCreatedRow(sec, row, info.createdSchedule!)
                                        }
                                        className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-60"
                                      >
                                        <Check className="w-3 h-3" />
                                        <span>{savingRowId === row.id ? 'সেভ...' : 'সেভ'}</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleCancelEditCreatedRow(sec.id, row.id)}
                                        className="px-2 py-1 bg-slate-200 hover:bg-slate-300 text-slate-800 rounded text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                      >
                                        <X className="w-3 h-3" />
                                        <span>বাতিল</span>
                                      </button>
                                    </div>
                                  ) : (
                                    <>
                                      <span className="inline-flex items-center gap-1 text-emerald-700 font-mono">
                                        <Check className="w-3.5 h-3.5 shrink-0" />
                                        <span>তৈরি · {info.createdSchedule.tripNo}</span>
                                      </span>
                                      <div className="inline-flex items-center gap-0.5 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleStartEditCreatedRow(
                                              sec.id,
                                              row,
                                              info.createdSchedule!
                                            )
                                          }
                                          title="এই ট্রিপ এডিট করুন"
                                          className="p-1 rounded hover:bg-amber-100 text-amber-700 cursor-pointer"
                                        >
                                          <Edit3 className="w-3.5 h-3.5" />
                                        </button>
                                        {canDeleteTrips && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setDeleteCreatedRowModal({
                                                sectionId: sec.id,
                                                rowId: row.id,
                                                schedule: info.createdSchedule!,
                                              })
                                            }
                                            title="এই ট্রিপ ডিলিট করুন"
                                            className="p-1 rounded hover:bg-red-100 text-red-600 cursor-pointer"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        )}
                                      </div>
                                    </>
                                  )
                                ) : isDuplicate ? (
                                  <span className="inline-flex items-center gap-1 text-red-600">
                                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                    <span>{info?.duplicateText || 'ডুপ্লিকেট সময়'}</span>
                                  </span>
                                ) : isIncomplete ? (
                                  <span className="inline-flex items-center gap-1 text-amber-700">
                                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                    <span>অসম্পূর্ণ · {info?.errorText}</span>
                                  </span>
                                ) : isReady ? (
                                  <span className="inline-flex items-center gap-1 text-[#1d4ed8]">
                                    <CheckCircle className="w-3.5 h-3.5 shrink-0" />
                                    <span>{draft.vehicleId ? 'প্রস্তুত' : 'প্রস্তুত (গাড়ি বাকি)'}</span>
                                  </span>
                                ) : (
                                  <span className="text-slate-400 font-medium">ফাঁকা (স্কিপ হবে)</span>
                                )}

                                {!isCreated && (draft.vehicleId || draft.supervisor || draft.driver) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setChartDirty(true);
                                      setRowDrafts((prev) => {
                                        const next = { ...prev };
                                        delete next[row.id];
                                        return next;
                                      });
                                    }}
                                    title="এই সারির গাড়ি ও সুপারভাইজার খালি করুন"
                                    className="p-1 rounded hover:bg-slate-200/70 text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>

                            {/* 8. Row Order / Delete Controls (Only in Template Edit Mode) */}
                            {editTemplateMode && (
                              <td className="py-1.5 px-2 border-l border-slate-200 text-center">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={idx === 0}
                                    onClick={() => handleMoveRow(sec.id, row.id, -1)}
                                    className="p-1 rounded hover:bg-slate-100 text-slate-600 disabled:opacity-30 cursor-pointer"
                                    title="উপরে তুলুন"
                                  >
                                    <ArrowUp className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === sec.rows.length - 1}
                                    onClick={() => handleMoveRow(sec.id, row.id, 1)}
                                    className="p-1 rounded hover:bg-slate-100 text-slate-600 disabled:opacity-30 cursor-pointer"
                                    title="নিচে নামান"
                                  >
                                    <ArrowDown className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteRow(sec.id, row.id)}
                                    className="p-1 rounded hover:bg-red-50 text-red-600 cursor-pointer"
                                    title="সারি মুছুন"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            )}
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
      )}

      {/* New Section Modal */}
      {newSectionModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-4 py-3 bg-[#1d4ed8] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <TableProperties className="w-4 h-4" />
                <h3 className="text-sm font-bold">নতুন রুট/টার্মিনাল সেকশন যোগ করুন</h3>
              </div>
              <button
                type="button"
                onClick={() => setNewSectionModalOpen(false)}
                className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSection} className="p-4 space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  সেকশনের শিরোনাম *
                </label>
                <input
                  type="text"
                  required
                  value={newSectionTitle}
                  onChange={(e) => setNewSectionTitle(e.target.value)}
                  placeholder="যেমন: মাদারীপুর থেকে গুলিস্তান বা কালকিনি"
                  className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-lg text-xs font-bold text-slate-900 outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    ফোন নম্বর (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    value={newSectionPhone}
                    onChange={(e) => setNewSectionPhone(e.target.value)}
                    placeholder="যেমন: ০১৩০-২১৬০৮৩৫"
                    className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-lg text-xs font-mono font-bold text-slate-900 outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    ডিফল্ট আপ রুট (ভাড়ার জন্য)
                  </label>
                  <select
                    value={newSectionRouteId}
                    onChange={(e) => setNewSectionRouteId(e.target.value)}
                    className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-lg text-xs font-bold text-slate-900 outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                  >
                    <option value="">নির্বাচন করুন</option>
                    {upRoutes.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.routeNumber ? `#${toBengaliDigits(r.routeNumber)} · ` : ''}
                        {stripRouteNumberPrefix(r.name)} ({formatTaka(r.baseFare || 0)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="p-3 bg-[#f8fafc] border border-slate-200 rounded-xl space-y-2.5">
                <div className="text-[11px] font-extrabold text-[#1e3a8a]">
                  প্রাথমিক সময়সূচি সারি তৈরি (ডিজিটাল ঘড়িসহ)
                </div>
                <DigitalClockPicker
                  label="প্রথম গাড়ি ছাড়ার সময়"
                  value={newSectionStartTime}
                  onChange={setNewSectionStartTime}
                />
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      মোট সারি সংখ্যা
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      value={newSectionRowCount}
                      onChange={(e) => setNewSectionRowCount(parseInt(e.target.value, 10) || 1)}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono font-bold text-slate-900 outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      সময়ের ব্যবধান (মিনিট)
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={240}
                      step={5}
                      value={newSectionInterval}
                      onChange={(e) => setNewSectionInterval(parseInt(e.target.value, 10) || 20)}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono font-bold text-slate-900 outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setNewSectionModalOpen(false)}
                  className="min-h-[40px] px-4 py-2 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] px-4 py-2 bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-lg text-xs font-extrabold cursor-pointer"
                >
                  সেকশন যোগ করুন
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Multi-Slot Quick Generator Modal */}
      {slotGenModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-4 py-3 bg-[#1d4ed8] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4" />
                <h3 className="text-sm font-bold">একসাথে একাধিক সময়ের সারি যোগ করুন</h3>
              </div>
              <button
                type="button"
                onClick={() => setSlotGenModal(null)}
                className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleApplySlotGenerator} className="p-4 space-y-3">
              <DigitalClockPicker
                label="শুরুর সময় (ডিজিটাল ঘড়ি)"
                value={slotGenModal.startTime}
                onChange={(t) =>
                  setSlotGenModal((prev) => (prev ? { ...prev, startTime: t } : prev))
                }
              />

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    কয়টি সারি তৈরি হবে
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={slotGenModal.count}
                    onChange={(e) =>
                      setSlotGenModal((prev) =>
                        prev ? { ...prev, count: parseInt(e.target.value, 10) || 1 } : prev
                      )
                    }
                    className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-lg text-xs font-mono font-bold text-slate-900 outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    সময়ের ব্যবধান (মিনিট)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={240}
                    step={5}
                    value={slotGenModal.intervalMinutes}
                    onChange={(e) =>
                      setSlotGenModal((prev) =>
                        prev
                          ? { ...prev, intervalMinutes: parseInt(e.target.value, 10) || 20 }
                          : prev
                      )
                    }
                    className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-lg text-xs font-mono font-bold text-slate-900 outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                  />
                </div>
              </div>

              <div className="flex gap-1 p-1 rounded-xl vms-tab-group">
                <button
                  type="button"
                  onClick={() =>
                    setSlotGenModal((prev) => (prev ? { ...prev, mode: 'append' } : prev))
                  }
                  className={`flex-1 py-2 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                    slotGenModal.mode === 'append' ? 'vms-tab-selected' : 'vms-tab-idle'
                  }`}
                >
                  নিচে যোগ করুন
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSlotGenModal((prev) => (prev ? { ...prev, mode: 'replace' } : prev))
                  }
                  className={`flex-1 py-2 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                    slotGenModal.mode === 'replace' ? 'vms-tab-selected' : 'vms-tab-idle'
                  }`}
                >
                  পুরনো সারি বদলে নতুন
                </button>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setSlotGenModal(null)}
                  className="min-h-[40px] px-4 py-2 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] px-4 py-2 bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-lg text-xs font-extrabold cursor-pointer"
                >
                  স্লট যোগ করুন
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Saved Dated Chart Confirmation Modal */}
      {deleteChartModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-4 py-3 bg-rose-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trash2 className="w-4 h-4" />
                <h3 className="text-sm font-bold">সংরক্ষিত চার্ট ডিলিট নিশ্চিত করুন</h3>
              </div>
              <button
                type="button"
                onClick={() => setDeleteChartModal(null)}
                className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs text-slate-800">
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl space-y-1">
                <div className="font-extrabold text-rose-900">
                  তারিখ: {formatBengaliDate(deleteChartModal.summary.date)} (
                  {getBengaliDayName(deleteChartModal.summary.date)})
                </div>
                <div className="text-slate-700 font-semibold">
                  এন্ট্রি: {toBengaliDigits(deleteChartModal.summary.filledCount)}টি · তৈরি ট্রিপ:{' '}
                  {toBengaliDigits(deleteChartModal.summary.createdCount)}টি
                </div>
              </div>

              {deleteChartModal.summary.upSchedulesCount > 0 && (
                <label className="flex items-start gap-2.5 p-2.5 bg-[#f8fafc] border border-slate-200 rounded-lg cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deleteChartModal.deleteSchedules}
                    onChange={(e) =>
                      setDeleteChartModal((prev) =>
                        prev ? { ...prev, deleteSchedules: e.target.checked } : null
                      )
                    }
                    className="mt-0.5 w-4 h-4 accent-rose-600 cursor-pointer"
                  />
                  <span className="text-[11px] font-bold text-slate-700 leading-relaxed">
                    এই তারিখের তৈরি করা খালি আপ ট্রিপগুলোও (যাতে কোনো বুকিং বা সমন্বয় হয়নি) মুছে ফেলুন
                  </span>
                </label>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setDeleteChartModal(null)}
                  className="min-h-[38px] px-4 py-2 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  disabled={deletingChart}
                  onClick={handleConfirmDeleteSavedChart}
                  className="min-h-[38px] px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-extrabold cursor-pointer disabled:opacity-60"
                >
                  {deletingChart ? 'ডিলিট হচ্ছে...' : 'নিশ্চিত ডিলিট করুন'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Single Created Trip Row Confirmation Modal */}
      {deleteCreatedRowModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-4 py-3 bg-rose-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trash2 className="w-4 h-4" />
                <h3 className="text-sm font-bold">ট্রিপ ডিলিট নিশ্চিত করুন</h3>
              </div>
              <button
                type="button"
                onClick={() => setDeleteCreatedRowModal(null)}
                className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs text-slate-800">
              <p className="font-semibold text-slate-700">
                আপনি কি নিশ্চিতভাবে নিচের তৈরি করা আপ ট্রিপটি ডিলিট করতে চান?
              </p>
              <div className="p-3 bg-[#f8fafc] border border-slate-200 rounded-xl space-y-1 font-bold">
                <div className="text-[#1e3a8a]">
                  ট্রিপ নং: {deleteCreatedRowModal.schedule.tripNo} · সময়:{' '}
                  {formatTime12Hour(deleteCreatedRowModal.schedule.departureTime)}
                </div>
                <div>
                  গাড়ি: {deleteCreatedRowModal.schedule.vehicleRegNo || 'অনির্ধারিত'} · সুপারভাইজার:{' '}
                  {deleteCreatedRowModal.schedule.supervisor}
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                ট্রিপে সক্রিয় সিট বুকিং থাকলে নিরাপত্তার কারণে ডিলিট হবে না।
              </p>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setDeleteCreatedRowModal(null)}
                  className="min-h-[38px] px-4 py-2 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  disabled={deletingCreatedRow}
                  onClick={handleConfirmDeleteCreatedRow}
                  className="min-h-[38px] px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-extrabold cursor-pointer disabled:opacity-60"
                >
                  {deletingCreatedRow ? 'ডিলিট হচ্ছে...' : 'ডিলিট করুন'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Group Messaging Trip Chart Image Share Modal (Strictly JPG/PNG <= 5MB) */}
      {groupShareModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 max-w-md w-full overflow-hidden">
            <div className="vms-bevel-header px-4 py-3 flex items-center justify-between border-b border-slate-200 dark:border-slate-700">
              <div className="flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-teal-600 dark:text-[#5ceeff]" />
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  গ্রুপ চ্যাটে ট্রিপ চার্টের ছবি পাঠান
                </h3>
              </div>
              <button
                type="button"
                onClick={() => !sharingToGroup && setGroupShareModalOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3.5 text-xs">
              <div className="p-2.5 rounded-lg bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800/60 text-teal-900 dark:text-teal-200 font-semibold leading-relaxed">
                তারিখ: <span className="font-extrabold">{formatBengaliDate(targetDate)}</span>
                <br />
                গ্রুপ মেসেজিংয়ে সরাসরি ইমেজ হিসেবে শেয়ার হবে (শুধুমাত্র PNG বা JPG ফরম্যাট, সর্বোচ্চ ৫ MB · PDF নয়)।
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  ইমেজ ফরম্যাট নির্বাচন করুন
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setGroupShareFormat('png')}
                    className={`min-h-[38px] rounded-lg border text-xs font-extrabold cursor-pointer transition-colors ${
                      groupShareFormat === 'png'
                        ? 'bg-teal-600 text-white border-teal-600'
                        : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-600'
                    }`}
                  >
                    PNG ছবি (পরিষ্কার)
                  </button>
                  <button
                    type="button"
                    onClick={() => setGroupShareFormat('jpeg')}
                    className={`min-h-[38px] rounded-lg border text-xs font-extrabold cursor-pointer transition-colors ${
                      groupShareFormat === 'jpeg'
                        ? 'bg-teal-600 text-white border-teal-600'
                        : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-600'
                    }`}
                  >
                    JPG ছবি (হালকা সাইজ)
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                  ছবির সাথে বার্তা (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  value={groupShareNote}
                  onChange={(e) => setGroupShareNote(e.target.value)}
                  placeholder={`যেমন: ${formatBengaliDate(targetDate)} এর চূড়ান্ত আপ ট্রিপ চার্ট`}
                  className="w-full min-h-[38px] px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-xs text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  disabled={sharingToGroup}
                  onClick={() => setGroupShareModalOpen(false)}
                  className="min-h-[38px] px-3.5 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-lg text-xs font-bold cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  disabled={sharingToGroup}
                  onClick={handleShareChartToGroup}
                  className="min-h-[38px] px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{sharingToGroup ? 'তৈরি ও পাঠানো হচ্ছে...' : 'গ্রুপ চ্যাটে পাঠান'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Printable & PDF A4 Excel Sheet (#printable-digital-trip-chart) */}
      <div
        id="printable-digital-trip-chart"
        className="hidden print:block"
        style={{
          backgroundColor: '#ffffff',
          color: '#000000',
          fontFamily: "'Noto Sans Bengali', 'Plus Jakarta Sans', sans-serif",
          width: '100%',
        }}
      >
        <div
          style={{
            borderBottom: '2px solid #000000',
            paddingBottom: '8px',
            marginBottom: '10px',
            textAlign: 'center',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '10px',
              marginBottom: '4px',
            }}
          >
            <img
              src={companyLogo}
              alt={companyName}
              style={{
                width: '34px',
                height: '34px',
                objectFit: 'contain',
                borderRadius: '6px',
                border: '1px solid #cbd5e1',
                backgroundColor: '#ffffff',
              }}
            />
            <span
              style={{
                fontSize: '18px',
                fontWeight: 800,
                color: '#000000',
                lineHeight: 1.2,
              }}
            >
              {companyName}
            </span>
          </div>
          <div
            style={{
              fontSize: '13px',
              fontWeight: 700,
              color: '#000000',
            }}
          >
            দৈনিক ট্রিপ চার্ট - {printableChartData.dateBn}
            {printableChartData.dayNameBn ? `, ${printableChartData.dayNameBn}` : ''}
          </div>
        </div>

        <table
          className="no-excel-table"
          style={{
            width: '100%',
            borderCollapse: 'separate',
            borderSpacing: 0,
            borderTop: '1.5px solid #000000',
            borderLeft: '1.5px solid #000000',
            fontSize: '13.5px',
            color: '#000000',
            backgroundColor: '#ffffff',
          }}
        >
          <thead>
            <tr style={{ backgroundColor: '#f1f5f9', color: '#000000' }}>
              <th
                style={{
                  borderRight: '1px solid #000000',
                  borderBottom: '1.5px solid #000000',
                  padding: '8px 7px 11px 7px',
                  textAlign: 'center',
                  fontWeight: 800,
                  fontSize: '13px',
                  verticalAlign: 'middle',
                  width: '46px',
                }}
              >
                ক্রম
              </th>
              <th
                style={{
                  borderRight: '1px solid #000000',
                  borderBottom: '1.5px solid #000000',
                  padding: '8px 7px 11px 7px',
                  textAlign: 'center',
                  fontWeight: 800,
                  fontSize: '13px',
                  verticalAlign: 'middle',
                  width: '68px',
                }}
              >
                প্রহর
              </th>
              <th
                style={{
                  borderRight: '1px solid #000000',
                  borderBottom: '1.5px solid #000000',
                  padding: '8px 7px 11px 7px',
                  textAlign: 'center',
                  fontWeight: 800,
                  fontSize: '13px',
                  verticalAlign: 'middle',
                  width: '92px',
                }}
              >
                সময়
              </th>
              <th
                style={{
                  borderRight: '1px solid #000000',
                  borderBottom: '1.5px solid #000000',
                  padding: '8px 7px 11px 7px',
                  textAlign: 'center',
                  fontWeight: 800,
                  fontSize: '13px',
                  verticalAlign: 'middle',
                  width: '108px',
                }}
              >
                গাড়ি নাম্বার
              </th>
              <th
                style={{
                  borderRight: '1px solid #000000',
                  borderBottom: '1.5px solid #000000',
                  padding: '8px 7px 11px 7px',
                  textAlign: 'left',
                  fontWeight: 800,
                  fontSize: '13px',
                  verticalAlign: 'middle',
                }}
              >
                সুপারভাইজার
              </th>
              <th
                style={{
                  borderRight: '1px solid #000000',
                  borderBottom: '1.5px solid #000000',
                  padding: '8px 7px 11px 7px',
                  textAlign: 'left',
                  fontWeight: 800,
                  fontSize: '13px',
                  verticalAlign: 'middle',
                }}
              >
                রুটের নাম
              </th>
              <th
                style={{
                  borderRight: '1px solid #000000',
                  borderBottom: '1.5px solid #000000',
                  padding: '8px 7px 11px 7px',
                  textAlign: 'left',
                  fontWeight: 800,
                  fontSize: '13px',
                  verticalAlign: 'middle',
                }}
              >
                ড্রাইভার
              </th>
            </tr>
          </thead>
          <tbody>
            {printableChartData.grouped.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  style={{
                    borderRight: '1px solid #000000',
                    borderBottom: '1px solid #000000',
                    padding: '14px 8px 16px 8px',
                    textAlign: 'center',
                    color: '#000000',
                  }}
                >
                  কোনো ট্রিপ চার্ট ডাটা পাওয়া যায়নি।
                </td>
              </tr>
            ) : (
              printableChartData.grouped.map((grp) => (
                <React.Fragment key={grp.sectionId}>
                  {printableChartData.grouped.length > 1 && (
                    <tr style={{ backgroundColor: '#e2e8f0' }}>
                      <td
                        colSpan={7}
                        style={{
                          borderRight: '1px solid #000000',
                          borderBottom: '1px solid #000000',
                          padding: '6px 8px 9px 8px',
                          fontWeight: 800,
                          fontSize: '13px',
                          color: '#000000',
                          textAlign: 'left',
                          verticalAlign: 'middle',
                        }}
                      >
                        {grp.sectionTitle}
                      </td>
                    </tr>
                  )}
                  {grp.rows.map((r, idx) => (
                    <tr
                      key={r.id}
                      style={{
                        backgroundColor: idx % 2 === 1 ? '#f8fafc' : '#ffffff',
                        color: '#000000',
                      }}
                    >
                      <td
                        style={{
                          borderRight: '1px solid #000000',
                          borderBottom: '1px solid #000000',
                          padding: '7px 7px 11px 7px',
                          lineHeight: 1.45,
                          verticalAlign: 'middle',
                          textAlign: 'center',
                          fontWeight: 700,
                          color: '#0f172a',
                        }}
                      >
                        {r.serialBn}
                      </td>
                      <td
                        style={{
                          borderRight: '1px solid #000000',
                          borderBottom: '1px solid #000000',
                          padding: '7px 7px 11px 7px',
                          lineHeight: 1.45,
                          verticalAlign: 'middle',
                          textAlign: 'center',
                          fontWeight: 800,
                          color: '#0f172a',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {r.prohor}
                      </td>
                      <td
                        style={{
                          borderRight: '1px solid #000000',
                          borderBottom: '1px solid #000000',
                          padding: '7px 7px 11px 7px',
                          lineHeight: 1.45,
                          verticalAlign: 'middle',
                          textAlign: 'center',
                          fontWeight: 800,
                          color: '#15803d',
                          fontFamily: 'monospace',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {r.timeText}
                      </td>
                      <td
                        style={{
                          borderRight: '1px solid #000000',
                          borderBottom: '1px solid #000000',
                          padding: '7px 7px 11px 7px',
                          lineHeight: 1.45,
                          verticalAlign: 'middle',
                          textAlign: 'center',
                          fontWeight: 800,
                          color: '#dc2626',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {r.vehicleNo}
                      </td>
                      <td
                        style={{
                          borderRight: '1px solid #000000',
                          borderBottom: '1px solid #000000',
                          padding: '7px 7px 11px 7px',
                          lineHeight: 1.45,
                          verticalAlign: 'middle',
                          textAlign: 'left',
                          fontWeight: 800,
                          color: '#1d4ed8',
                        }}
                      >
                        {r.supervisor}
                      </td>
                      <td
                        style={{
                          borderRight: '1px solid #000000',
                          borderBottom: '1px solid #000000',
                          padding: '7px 7px 11px 7px',
                          lineHeight: 1.45,
                          verticalAlign: 'middle',
                          textAlign: 'left',
                          fontWeight: 600,
                          color: '#0f172a',
                        }}
                      >
                        {r.routeName}
                      </td>
                      <td
                        style={{
                          borderRight: '1px solid #000000',
                          borderBottom: '1px solid #000000',
                          padding: '7px 7px 11px 7px',
                          lineHeight: 1.45,
                          verticalAlign: 'middle',
                          textAlign: 'left',
                          fontWeight: 600,
                          color: '#0f172a',
                        }}
                      >
                        {r.driver}
                      </td>
                    </tr>
                  ))}
                </React.Fragment>
              ))
            )}
          </tbody>
        </table>

        <div
          style={{
            marginTop: '10px',
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: '11.5px',
            fontWeight: 700,
            color: '#334155',
            borderTop: '1px solid #cbd5e1',
            paddingTop: '6px',
          }}
        >
          <span>মোট সারি: {toBengaliDigits(printableChartData.totalRows)} টি</span>
          <span>স্বাক্ষর (ম্যানেজার): ______________________</span>
        </div>
      </div>
    </div>
  );
};
