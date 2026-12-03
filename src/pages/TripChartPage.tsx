import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { api } from '../services/api.ts';
import type {
  Vehicle,
  RouteItem,
  Schedule,
  Driver,
  TripChartSection,
  TripChartRow,
  BulkChartTripEntry,
} from '../types/index.ts';
import type { NavTab } from '../components/Sidebar.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { useDataSync } from '../hooks/useDataSync.ts';
import { useBrandLogoUrl } from '../utils/brandAssets.ts';
import { printElementById, downloadElementAsPDF } from '../utils/pdfGenerator.ts';
import {
  getTodayDhakaDate,
  getTomorrowDhakaDate,
  toBengaliDigits,
  formatBengaliDate,
  formatTime12Hour,
  formatTaka,
} from '../utils/formatters.ts';
import {
  sortRoutesByNumber,
  stripRouteNumberPrefix,
} from '../utils/routeSort.ts';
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
} from 'lucide-react';

interface RowDraft {
  vehicleId: string;
  driver: string;
  supervisor: string;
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
  const { user } = useAuth();
  const brandLogoUrl = useBrandLogoUrl();
  const companyName = user?.company?.name || 'Vehicles Management System';
  const companyLogo = user?.company?.logoUrl || brandLogoUrl;

  const todayDate = getTodayDhakaDate();
  const tomorrowDate = getTomorrowDhakaDate();

  // Single top operational date (default: tomorrow)
  const [targetDate, setTargetDate] = useState<string>(tomorrowDate);
  const [shareBanner, setShareBanner] = useState<{ msg: string; waUrl: string } | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState<boolean>(false);

  // Master data
  const [sections, setSections] = useState<TripChartSection[]>([]);
  const [templateUpdatedAt, setTemplateUpdatedAt] = useState<string>('');
  const [templateDirty, setTemplateDirty] = useState<boolean>(false);
  const [editTemplateMode, setEditTemplateMode] = useState<boolean>(false);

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

  const upRoutes = useMemo(
    () => sortRoutesByNumber(routes.filter((r) => r.status === 'active' && r.direction === 'UP')),
    [routes]
  );

  const routeMap = useMemo(() => new Map(routes.map((r) => [r.id, r])), [routes]);
  const vehicleMap = useMemo(() => new Map(vehicles.map((v) => [v.id, v])), [vehicles]);

  const loadPrerequisites = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [tmplRes, vRes, rRes, sRes, dRes] = await Promise.all([
        api.getTripChartTemplate(),
        api.getVehicles(),
        api.getRoutes(),
        api.getSupervisors(),
        api.getDrivers(),
      ]);

      setVehicles((vRes.vehicles || []).filter((v) => v.status === 'active'));
      setRoutes(rRes.routes || []);
      setSupervisors((sRes.supervisors || []).filter((s) => s.status !== 'inactive'));
      setDrivers((dRes.drivers || []).filter((d) => d.status !== 'inactive'));

      if (tmplRes?.template) {
        setSections(tmplRes.template.sections || []);
        setTemplateUpdatedAt(tmplRes.template.updatedAt || '');
        setTemplateDirty(false);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'ডিজিটাল ট্রিপ চার্ট ডাটা লোড করা যায়নি।');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDaySchedules = useCallback(async () => {
    setLoadingDaySchedules(true);
    try {
      const res = await api.getSchedules({
        date: targetDate,
      });
      const activeList = (res.schedules || []).filter((s) => s.status !== 'cancelled');
      setAllDayRelatedSchedules(activeList);
      setExistingSchedules(
        activeList.filter((s) => s.date === targetDate && s.direction === 'UP')
      );
    } catch (err) {
      console.error('Failed to load day schedules:', err);
    } finally {
      setLoadingDaySchedules(false);
    }
  }, [targetDate]);

  useEffect(() => {
    loadPrerequisites();
  }, [loadPrerequisites]);

  useEffect(() => {
    loadDaySchedules();
  }, [loadDaySchedules]);

  useDataSync(loadDaySchedules);

  // When targetDate changes, reset any stale incomplete alert
  useEffect(() => {
    setShowIncompleteAlert(false);
    setSuccessMsg('');
    setErrorMsg('');
  }, [targetDate]);

  // Match template rows to existing UP schedules on targetDate
  // Strategy: match by (routeId === s.routeId || !row.routeId) AND departureTime === s.departureTime (1-to-1 greedy consume)
  const matchedScheduleByRowId = useMemo(() => {
    const map = new Map<string, Schedule>();
    const consumedScheduleIds = new Set<string>();

    for (const sec of sections) {
      for (const row of sec.rows || []) {
        const effRouteId = row.routeId || sec.defaultRouteId || upRoutes[0]?.id || '';
        const match = existingSchedules.find((s) => {
          if (consumedScheduleIds.has(s.id)) return false;
          if (s.departureTime.trim() !== row.departureTime.trim()) return false;
          if (effRouteId && s.routeId !== effRouteId) return false;
          return true;
        });
        if (match) {
          consumedScheduleIds.add(match.id);
          map.set(row.id, match);
        }
      }
    }
    return map;
  }, [sections, existingSchedules, upRoutes]);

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
      if (isHoldOnTarget || isPrevDayUnreturnedHold) {
        holdSet.add(s.vehicleId);
      }
    }
    return holdSet;
  }, [allDayRelatedSchedules, targetDate]);

  const orderedVehiclesForSelect = useMemo(() => {
    const avail = vehicles.filter((v) => !nightHoldVehicleIds.has(v.id));
    const held = vehicles.filter((v) => nightHoldVehicleIds.has(v.id));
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
          perRowStatus.set(row.id, {
            createdSchedule,
            draft: {
              vehicleId: createdSchedule.vehicleId,
              driver: createdSchedule.driver || '',
              supervisor: createdSchedule.supervisor,
            },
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

        if (!hasVeh || !hasSup) {
          perRowStatus.set(row.id, {
            draft,
            state: 'incomplete',
            errorText: !hasVeh ? 'গাড়ি নং দিন' : 'সুপারভাইজার দিন',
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
  }, [sections, existingSchedules, matchedScheduleByRowId, rowDrafts, upRoutes, routeMap]);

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

  // Update draft for a row (auto-populates driver when vehicle changes!)
  const updateRowDraft = (rowId: string, patch: Partial<RowDraft>) => {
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

  // Template mutation helpers
  const mutateSections = (updater: (prev: TripChartSection[]) => TripChartSection[]) => {
    setSections((prev) => updater(prev));
    setTemplateDirty(true);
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
        'কিছু পূরণকৃত সারিতে গাড়ি বা সুপারভাইজার অসম্পূর্ণ অথবা ডুপ্লিকেট সময় রয়েছে। লাল চিহ্নিত সারি ঠিক করুন অথবা ফাঁকা রাখুন।'
      );
      return;
    }

    const entries: BulkChartTripEntry[] = [];
    for (const sec of sections) {
      for (const row of sec.rows || []) {
        const info = rowComputation.get(row.id);
        if (!info || info.state !== 'ready') continue;
        entries.push({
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
      setErrorMsg('সাবমিট করার জন্য কমপক্ষে একটি সারিতে গাড়ি নং এবং সুপারভাইজার উভয়ই নির্বাচন করুন।');
      return;
    }

    setSubmittingBulk(true);
    try {
      // Save template first automatically if user modified times/routes before bulk submit
      if (templateDirty) {
        const savedTmpl = await api.saveTripChartTemplate(sections);
        setTemplateUpdatedAt(savedTmpl.template.updatedAt || '');
        setTemplateDirty(false);
      }

      const res = await api.createSchedulesBulkChart({
        date: targetDate,
        entries,
      });

      await loadDaySchedules();

      // Clear drafts for newly created rows
      if (res.createdCount > 0) {
        setRowDrafts((prev) => {
          const next = { ...prev };
          for (const sec of sections) {
            for (const row of sec.rows || []) {
              const rowDraft = prev[row.id];
              if (!rowDraft?.vehicleId) continue;
              const createdMatch = res.createdSchedules.find(
                (s) =>
                  s.vehicleId === rowDraft.vehicleId &&
                  s.departureTime.trim() === row.departureTime.trim()
              );
              if (createdMatch) {
                delete next[row.id];
              }
            }
          }
          return next;
        });
      }

      const dupCount = res.skippedDuplicates?.length || 0;
      const errCount = res.errors?.length || 0;
      if (res.createdCount > 0) {
        setSuccessMsg(
          `সফল! ${formatBengaliDate(targetDate)} তারিখের জন্য সিরিয়ালি ${toBengaliDigits(
            res.createdCount
          )}টি আপ ট্রিপ তৈরি হয়েছে${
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

  // Printable & Shareable A4 Excel Sheet Data (6 exact columns, NO fare/rent column)
  const printableChartData = useMemo(() => {
    const hasAnyAssigned = visibleSections.some((sec) =>
      (sec.rows || []).some((row) => {
        const info = rowComputation.get(row.id);
        return info?.state === 'created' || Boolean(info?.draft.vehicleId);
      })
    );

    let runningSerial = 0;
    const grouped: Array<{
      sectionId: string;
      sectionTitle: string;
      rows: Array<{
        id: string;
        serialBn: string;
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
        return info?.state === 'created' || Boolean(info?.draft.vehicleId);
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
          return {
            id: row.id,
            serialBn: toBengaliDigits(runningSerial),
            timeText: formatTime12Hour(row.departureTime),
            vehicleNo: vehObj?.regNo || '-',
            supervisor: info?.draft.supervisor || '-',
            driver: info?.draft.driver || '-',
            routeName: routeObj ? stripRouteNumberPrefix(routeObj.name) : sec.title,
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

  const handleShareChart = async () => {
    const headerLine = `${companyName}\nদৈনিক ট্রিপ চার্ট - ${printableChartData.dateBn}${
      printableChartData.dayNameBn ? ` (${printableChartData.dayNameBn})` : ''
    }`;
    const bodyLines: string[] = [];
    for (const grp of printableChartData.grouped) {
      if (printableChartData.grouped.length > 1) {
        bodyLines.push(`\n[${grp.sectionTitle}]`);
      }
      for (const r of grp.rows) {
        bodyLines.push(
          `${r.serialBn}. ${r.timeText} | গাড়ী: ${r.vehicleNo} | সুভা: ${r.supervisor} | ড্রা: ${r.driver} | রুট: ${r.routeName}`
        );
      }
    }
    const shareText = `${headerLine}\n${bodyLines.join('\n')}`.trim();
    const waUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;

    try {
      if (navigator.share) {
        await navigator.share({
          title: `দৈনিক ট্রিপ চার্ট - ${printableChartData.dateBn}`,
          text: shareText,
        });
        setShareBanner({
          msg: 'ডিজিটাল ট্রিপ চার্ট সফলভাবে শেয়ার করা হয়েছে!',
          waUrl,
        });
        return;
      }
    } catch {
      // Fallback to clipboard below if user canceled or share not permitted inside iframe
    }

    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareText);
      }
      setShareBanner({
        msg: 'ডিজিটাল ট্রিপ চার্টের তালিকা ক্লিপবোর্ডে কপি হয়েছে! নিচ থেকে WhatsApp-এও পাঠাতে পারবেন।',
        waUrl,
      });
    } catch {
      setShareBanner({
        msg: 'শেয়ার করার জন্য নিচের WhatsApp বাটনে ক্লিক করুন।',
        waUrl,
      });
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
    <div className="space-y-3">
      {/* Top Cobalt Banner + Primary Date & Bulk Submit Control Strip */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="bg-[#1d4ed8] px-3.5 py-2.5 text-white flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
              <TableProperties className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xs sm:text-sm font-bold leading-tight truncate">
                ডিজিটাল আপ ট্রিপ চার্ট — মাস্টার সময়সূচি ও বাল্ক ট্রিপ তৈরি
              </h2>
              <p className="text-[11px] text-[#dbeafe] leading-tight truncate">
                শুধু আপ ট্রিপ (UP) · এক ক্লিকে সিরিয়াল ট্রিপ তৈরি · গাড়িতে অটো ড্রাইভার · ফাঁকা সারি অটো-স্কিপ
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handlePrintChart}
              className="min-h-[36px] px-3 py-1.5 bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-lg text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
              title="A4 এক্সেল শিট আকারে প্রিন্ট করুন"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>প্রিন্ট</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadChartPDF}
              disabled={downloadingPdf}
              className="min-h-[36px] px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[11px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              title="A4 এক্সেল শিট PDF ডাউনলোড করুন"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{downloadingPdf ? 'PDF...' : 'PDF'}</span>
            </button>

            <button
              type="button"
              onClick={handleShareChart}
              className="min-h-[36px] px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
              title="ডিজিটাল ট্রিপ চার্ট শেয়ার করুন"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>শেয়ার</span>
            </button>

            {onNavigateTo && (
              <button
                type="button"
                onClick={() => onNavigateTo('daily_schedules')}
                className="min-h-[36px] px-3 py-1.5 bg-[#1e40af] hover:bg-[#1e3a8a] text-white rounded-lg text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <CalendarDays className="w-3.5 h-3.5" />
                <span>দৈনিক ট্রিপ লগ দেখুন</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleBulkSubmit}
              disabled={submittingBulk || summaryCounts.ready === 0}
              className="min-h-[38px] px-3.5 py-1.5 bg-[#0284c7] hover:bg-[#0369a1] text-white rounded-lg text-xs font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {submittingBulk
                  ? 'ট্রিপ তৈরি হচ্ছে...'
                  : `সব প্রস্তুত ট্রিপ তৈরি করুন (${toBengaliDigits(summaryCounts.ready)})`}
              </span>
            </button>
          </div>
        </div>

        {/* Operational Date + Filter + Template Controls Bar */}
        <div className="px-3.5 py-2.5 bg-[#f8fafc] border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
          {/* Date Selector (Defaults to Tomorrow) */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#1d4ed8] shrink-0" />
              <span className="text-[11px] font-bold text-slate-600">ট্রিপের তারিখ:</span>
              <DateInput
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="text-xs font-extrabold text-[#1e3a8a] font-mono tabular-nums"
              />
            </div>

            <div className="inline-flex items-center gap-1 p-0.5 rounded-lg vms-tab-group">
              <button
                type="button"
                onClick={() => setTargetDate(tomorrowDate)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer transition-all ${
                  targetDate === tomorrowDate ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                আগামীকাল
              </button>
              <button
                type="button"
                onClick={() => setTargetDate(todayDate)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer transition-all ${
                  targetDate === todayDate ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                আজ
              </button>
            </div>

            <button
              type="button"
              onClick={handleFillFromPreviousDay}
              disabled={fillingYesterday || loadingDaySchedules}
              className="min-h-[34px] px-2.5 py-1.5 bg-white hover:bg-[#eff6ff] text-[#1e3a8a] border border-slate-200 rounded-lg text-[11px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              title="গতকালের আপ ট্রিপ অনুযায়ী ফাঁকা সারিতে গাড়ি ও সুপারভাইজার বসিয়ে নিন"
            >
              <Copy className="w-3.5 h-3.5 text-[#1d4ed8]" />
              <span>{fillingYesterday ? 'আনা হচ্ছে...' : 'আগের দিনের গাড়ি বসান'}</span>
            </button>
          </div>

          {/* Section Filter, Search & Template Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedSectionFilter}
              onChange={(e) => setSelectedSectionFilter(e.target.value)}
              className="min-h-[34px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-[11px] font-bold text-slate-800 outline-none focus:ring-2 focus:ring-[#1d4ed8]"
            >
              <option value="ALL">সকল রুট চার্ট ({toBengaliDigits(sections.length)})</option>
              {sections.map((sec) => (
                <option key={sec.id} value={sec.id}>
                  {sec.title} ({toBengaliDigits(sec.rows.length)})
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="সময় / গাড়ি / সুভা খুঁজুন..."
                className="min-h-[34px] pl-7 pr-2.5 py-1 bg-white border border-slate-200 rounded-lg text-[11px] font-medium text-slate-900 outline-none focus:ring-2 focus:ring-[#1d4ed8] w-44"
              />
            </div>

            <button
              type="button"
              onClick={() => setEditTemplateMode((v) => !v)}
              className={`min-h-[34px] px-2.5 py-1.5 rounded-lg text-[11px] font-bold border flex items-center gap-1 cursor-pointer transition-colors ${
                editTemplateMode
                  ? 'bg-[#1e3a8a] text-white border-[#1e3a8a]'
                  : 'bg-white text-slate-800 border-slate-200 hover:bg-[#eff6ff]'
              }`}
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>{editTemplateMode ? 'এডিট মোড চালু' : 'টেমপ্লেট এডিট'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setNewSectionRouteId(upRoutes[0]?.id || '');
                setNewSectionModalOpen(true);
              }}
              className="min-h-[34px] px-2.5 py-1.5 bg-white hover:bg-[#eff6ff] text-[#1e3a8a] border border-slate-200 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[#1d4ed8]" />
              <span>নতুন সেকশন</span>
            </button>

            <button
              type="button"
              onClick={handleSaveTemplate}
              disabled={savingTemplate}
              className={`min-h-[34px] px-3 py-1.5 rounded-lg text-[11px] font-extrabold flex items-center gap-1.5 cursor-pointer transition-colors ${
                templateDirty
                  ? 'bg-[#1d4ed8] hover:bg-[#1e40af] text-white shadow-sm'
                  : 'bg-white hover:bg-[#eff6ff] text-slate-800 border border-slate-200'
              }`}
            >
              <Save className="w-3.5 h-3.5" />
              <span>
                {savingTemplate
                  ? 'সংরক্ষণ হচ্ছে...'
                  : templateDirty
                  ? 'সময়সূচি টেমপ্লেট সংরক্ষণ করুন *'
                  : 'টেমপ্লেট সংরক্ষণ'}
              </span>
            </button>
          </div>
        </div>

        {/* Clean Unboxed Status Strip (Zero Pill Sandwiches) */}
        <div className="px-3.5 py-2 bg-white flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-700 font-semibold">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
            <span className="text-slate-900 font-bold">
              তারিখ: {formatBengaliDate(targetDate)}
            </span>
            <span className="text-slate-300">·</span>
            <span>মোট স্লট: {toBengaliDigits(summaryCounts.total)}</span>
            <span className="text-slate-300">·</span>
            <span className="text-[#1d4ed8] font-bold">
              প্রস্তুত: {toBengaliDigits(summaryCounts.ready)}
            </span>
            <span className="text-slate-300">·</span>
            <span className="text-emerald-700 font-bold">
              ইতিমধ্যে তৈরি: {toBengaliDigits(summaryCounts.created)}
            </span>
            <span className="text-slate-300">·</span>
            <span className="text-slate-500">
              ফাঁকা (স্কিপ হবে): {toBengaliDigits(summaryCounts.empty)}
            </span>
            <span className="text-slate-300">·</span>
            <span className="text-[#0f594d] font-bold">
              এভেইলেবল গাড়ি: {toBengaliDigits(Math.max(0, vehicles.length - nightHoldVehicleIds.size))}
            </span>
            <span className="text-slate-300">·</span>
            <span className="text-[#7c3f06] font-bold">
              নাইট হোল্ড: {toBengaliDigits(nightHoldVehicleIds.size)}
            </span>
            {summaryCounts.incomplete + summaryCounts.duplicate > 0 && (
              <>
                <span className="text-slate-300">·</span>
                <span className="text-red-600 font-bold">
                  সতর্কতা/অসম্পূর্ণ:{' '}
                  {toBengaliDigits(summaryCounts.incomplete + summaryCounts.duplicate)}
                </span>
              </>
            )}
          </div>
          {templateUpdatedAt && (
            <div className="text-[10px] text-slate-500 tabular-nums">
              সর্বশেষ টেমপ্লেট সংরক্ষণ: {formatBengaliDate(templateUpdatedAt)}{' '}
              {formatTime12Hour(templateUpdatedAt)}
            </div>
          )}
        </div>
      </div>

      {/* Feedback Alerts */}
      {shareBanner && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-900 dark:text-emerald-200 rounded-xl text-xs font-bold border border-emerald-200 dark:border-emerald-700/50 flex flex-wrap items-center justify-between gap-2 print:hidden">
          <div className="flex items-center gap-2">
            <Share2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-[#00ff88]" />
            <span>{shareBanner.msg}</span>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={shareBanner.waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>WhatsApp-এ পাঠান</span>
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
        /* Flat Single-Elevation Section Spreadsheets */
        <div className="space-y-4">
          {visibleSections.map((sec) => {
            const defaultRoute = sec.defaultRouteId ? routeMap.get(sec.defaultRouteId) : undefined;
            const secReadyCount = (sec.rows || []).filter(
              (r) => rowComputation.get(r.id)?.state === 'ready'
            ).length;
            const secCreatedCount = (sec.rows || []).filter(
              (r) => rowComputation.get(r.id)?.state === 'created'
            ).length;

            return (
              <div
                key={sec.id}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden"
              >
                {/* Section Header Strip (Reverted to Original Cobalt/Light Blue Style) */}
                <div className="px-3.5 py-2.5 bg-[#eff6ff] border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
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
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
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
                            ({stripRouteNumberPrefix(defaultRoute.name)} · গাড়ি ভাড়া {formatTaka(defaultRoute.baseFare || 0)})
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Section Summary & Quick Slot Tools */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span className="text-[11px] font-bold text-slate-600 tabular-nums">
                      স্লট: {toBengaliDigits(sec.rows.length)} · তৈরি:{' '}
                      <span className="text-emerald-700">{toBengaliDigits(secCreatedCount)}</span> ·
                      প্রস্তুত:{' '}
                      <span className="text-[#1d4ed8]">{toBengaliDigits(secReadyCount)}</span>
                    </span>

                    <button
                      type="button"
                      onClick={() => handleAddRowToSection(sec.id)}
                      className="px-2.5 py-1 bg-[#1d4ed8] hover:bg-[#1e40af] text-white border border-[#1e40af] rounded-md text-[11px] font-bold flex items-center gap-1 cursor-pointer"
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
                      className="px-2.5 py-1 bg-[#1e3a8a] hover:bg-[#1e40af] text-white border border-[#1e40af] rounded-md text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>একাধিক স্লট</span>
                    </button>

                    {editTemplateMode && sections.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleDeleteSection(sec.id)}
                        className="px-2 py-1 bg-white hover:bg-red-50 text-red-600 border border-red-200 rounded-md text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        title="সেকশন মুছুন"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Dense Spreadsheet Table (38px-42px rows, crisp 1px borders, NO Night Hold column) */}
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="bg-[#f8fafc] border-b border-slate-200 text-[11px] font-extrabold text-slate-700">
                        <th className="py-2 px-2.5 border-r border-slate-200 w-14 text-center">
                          ট্রিপ ক্র.
                        </th>
                        <th className="py-2 px-2.5 border-r border-slate-200 w-36">
                          গাড়ি ছাড়ার সময়
                        </th>
                        <th className="py-2 px-2.5 border-r border-slate-200 min-w-[180px]">
                          আপ রুট ও গাড়ি ভাড়া
                        </th>
                        <th className="py-2 px-2.5 border-r border-slate-200 min-w-[160px]">
                          গাড়ি নং
                        </th>
                        <th className="py-2 px-2.5 border-r border-slate-200 min-w-[140px]">
                          ড্রাইভার (অটো)
                        </th>
                        <th className="py-2 px-2.5 border-r border-slate-200 min-w-[150px]">
                          সুপারভাইজার
                        </th>
                        <th className="py-2 px-2.5 min-w-[150px]">অবস্থা</th>
                        {editTemplateMode && (
                          <th className="py-2 px-2 border-l border-slate-200 w-24 text-center">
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
                        const isDuplicate = state === 'duplicate';
                        const isIncomplete = state === 'incomplete';
                        const isReady = state === 'ready';

                        const draft = info?.draft || { vehicleId: '', driver: '', supervisor: '' };
                        const rowBg = isCreated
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
                                disabled={isCreated}
                                value={row.departureTime}
                                onChange={(newTime) =>
                                  handleUpdateRow(sec.id, row.id, { departureTime: newTime })
                                }
                              />
                            </td>

                            {/* 3. UP Route & Auto Vehicle Rent */}
                            <td className="py-1.5 px-2 border-r border-slate-200">
                              <div className="flex items-center justify-between gap-2">
                                <select
                                  disabled={isCreated}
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
                                <span
                                  className="text-[11px] font-mono font-bold tabular-nums text-[#1e3a8a] whitespace-nowrap shrink-0"
                                  title="রুট অনুযায়ী গাড়ি ভাড়া"
                                >
                                  {formatTaka(info?.vehicleRent || 0)}
                                </span>
                              </div>
                            </td>

                            {/* 4. Vehicle No (Triggers Driver Auto-Fill) */}
                            <td className="py-1.5 px-2 border-r border-slate-200">
                              <div className="flex items-center gap-1.5">
                                <select
                                  disabled={isCreated}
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
                                  <option value="">-- গাড়ি সিলেক্ট --</option>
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

                            {/* 5. Driver (Auto-Populated from Vehicle, Editable) */}
                            <td className="py-1.5 px-2 border-r border-slate-200">
                              <select
                                disabled={isCreated}
                                value={draft.driver}
                                onChange={(e) => updateRowDraft(row.id, { driver: e.target.value })}
                                className="w-full min-h-[34px] px-2 py-1 bg-white border border-slate-200 rounded-md text-xs font-bold text-slate-900 outline-none focus:ring-2 focus:ring-[#1d4ed8] disabled:bg-slate-100 disabled:text-slate-700"
                              >
                                <option value="">-- ড্রাইভার --</option>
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

                            {/* 6. Supervisor */}
                            <td className="py-1.5 px-2 border-r border-slate-200">
                              <select
                                disabled={isCreated}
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

                            {/* 7. Status Cell (Explicit text + icon, zero pills) */}
                            <td className="py-1.5 px-2.5 text-[11px] font-bold">
                              <div className="flex items-center justify-between gap-1.5">
                                {isCreated && info?.createdSchedule ? (
                                  <span className="inline-flex items-center gap-1 text-emerald-700 font-mono">
                                    <Check className="w-3.5 h-3.5 shrink-0" />
                                    <span>তৈরি হয়েছে · {info.createdSchedule.tripNo}</span>
                                  </span>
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
                                    <span>প্রস্তুত</span>
                                  </span>
                                ) : (
                                  <span className="text-slate-400 font-medium">ফাঁকা (স্কিপ হবে)</span>
                                )}

                                {!isCreated && (draft.vehicleId || draft.supervisor) && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setRowDrafts((prev) => {
                                        const next = { ...prev };
                                        delete next[row.id];
                                        return next;
                                      })
                                    }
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

      {/* Printable & PDF A4 Excel Sheet (#printable-digital-trip-chart) */}
      <div
        id="printable-digital-trip-chart"
        className="hidden print:block"
        style={{
          backgroundColor: '#ffffff',
          color: '#000000',
          fontFamily: "'Hind Siliguri', sans-serif",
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
          className="report-table no-excel-table"
          style={{
            width: '100%',
            borderCollapse: 'collapse',
            fontSize: '11px',
            color: '#000000',
            backgroundColor: '#ffffff',
          }}
        >
          <thead>
            <tr style={{ backgroundColor: '#f1f5f9', color: '#000000' }}>
              <th
                style={{
                  border: '1px solid #000000',
                  padding: '5px 6px',
                  textAlign: 'center',
                  fontWeight: 800,
                  width: '46px',
                }}
              >
                ক্রম
              </th>
              <th
                style={{
                  border: '1px solid #000000',
                  padding: '5px 6px',
                  textAlign: 'center',
                  fontWeight: 800,
                  width: '82px',
                }}
              >
                সময়
              </th>
              <th
                style={{
                  border: '1px solid #000000',
                  padding: '5px 6px',
                  textAlign: 'center',
                  fontWeight: 800,
                  width: '105px',
                }}
              >
                গাড়ী নং
              </th>
              <th
                style={{
                  border: '1px solid #000000',
                  padding: '5px 6px',
                  textAlign: 'left',
                  fontWeight: 800,
                }}
              >
                সুপারভাইজার
              </th>
              <th
                style={{
                  border: '1px solid #000000',
                  padding: '5px 6px',
                  textAlign: 'left',
                  fontWeight: 800,
                }}
              >
                ড্রাইভার
              </th>
              <th
                style={{
                  border: '1px solid #000000',
                  padding: '5px 6px',
                  textAlign: 'left',
                  fontWeight: 800,
                }}
              >
                রুটের নাম
              </th>
            </tr>
          </thead>
          <tbody>
            {printableChartData.grouped.length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  style={{
                    border: '1px solid #000000',
                    padding: '12px',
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
                        colSpan={6}
                        style={{
                          border: '1px solid #000000',
                          padding: '4px 6px',
                          fontWeight: 800,
                          color: '#000000',
                          textAlign: 'left',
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
                          border: '1px solid #000000',
                          padding: '4px 6px',
                          textAlign: 'center',
                          fontWeight: 700,
                        }}
                      >
                        {r.serialBn}
                      </td>
                      <td
                        style={{
                          border: '1px solid #000000',
                          padding: '4px 6px',
                          textAlign: 'center',
                          fontWeight: 700,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {r.timeText}
                      </td>
                      <td
                        style={{
                          border: '1px solid #000000',
                          padding: '4px 6px',
                          textAlign: 'center',
                          fontWeight: 800,
                        }}
                      >
                        {r.vehicleNo}
                      </td>
                      <td
                        style={{
                          border: '1px solid #000000',
                          padding: '4px 6px',
                          textAlign: 'left',
                          fontWeight: 600,
                        }}
                      >
                        {r.supervisor}
                      </td>
                      <td
                        style={{
                          border: '1px solid #000000',
                          padding: '4px 6px',
                          textAlign: 'left',
                          fontWeight: 600,
                        }}
                      >
                        {r.driver}
                      </td>
                      <td
                        style={{
                          border: '1px solid #000000',
                          padding: '4px 6px',
                          textAlign: 'left',
                          fontWeight: 600,
                        }}
                      >
                        {r.routeName}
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
            fontSize: '10px',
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
