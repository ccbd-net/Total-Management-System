import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  MessageSquare,
  Send,
  AlertTriangle,
  Pin,
  PinOff,
  Trash2,
  Users,
  Search,
  RefreshCw,
  Clock,
  Tag,
  X,
  Radio,
  Paperclip,
  Image as ImageIcon,
  FileText,
  Download,
  Calendar,
  CheckCircle2,
  ZoomIn,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useRealtime } from '../context/RealtimeContext.tsx';
import { api } from '../services/api.ts';
import { DateInput } from '../components/DateInput.tsx';
import { formatBengaliDate } from '../utils/formatters.ts';
import { getTodayDhakaDateKey } from '../utils/departureTiming.ts';
import { renderSavedTripChartToImageFile } from '../utils/tripChartImageExport.ts';
import type { NavTab } from '../components/Sidebar.tsx';
import type {
  RouteTimeSchedule,
  TeamMessage,
  TeamMessageAttachment,
  TeamMessagePriority,
  TripChartDateSummary,
} from '../types/index.ts';

interface TeamMessagingPageProps {
  onNavigateTo?: (tab: NavTab) => void;
}

function toBengaliDigits(val: number | string): string {
  const map: Record<string, string> = {
    '0': '০',
    '1': '১',
    '2': '২',
    '3': '৩',
    '4': '৪',
    '5': '৫',
    '6': '৬',
    '7': '৭',
    '8': '৮',
    '9': '৯',
  };
  return String(val).replace(/[0-9]/g, (d) => map[d] || d);
}

function formatMessageTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return '';
  }
}

function formatMessageDateGroup(iso: string): string {
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const today = new Date();
    const isSameDay =
      d.getFullYear() === today.getFullYear() &&
      d.getMonth() === today.getMonth() &&
      d.getDate() === today.getDate();
    if (isSameDay) return 'আজ';
    return d.toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' });
  } catch {
    return '';
  }
}

const QUICK_FIELD_CHIPS = [
  { label: 'গাড়ি ছেড়েছে', text: 'গাড়ি স্ট্যান্ড থেকে ছেড়ে দিয়েছে।', priority: 'normal' as TeamMessagePriority },
  { label: 'রাস্তায় জ্যাম / বিলম্ব', text: 'রাস্তায় যানজটের কারণে সামান্য বিলম্ব হচ্ছে।', priority: 'urgent' as TeamMessagePriority },
  { label: 'সিট খালি আছে', text: 'গাড়িতে সিট খালি আছে, রোড বুকিং নেওয়া যাচ্ছে।', priority: 'normal' as TeamMessagePriority },
  { label: 'গন্তব্যে পৌঁছেছে', text: 'গাড়ি নিরাপদে গন্তব্যে পৌঁছেছে।', priority: 'normal' as TeamMessagePriority },
];

function formatBytesLabel(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function getAuthenticatedMediaUrl(rawUrl: string): string {
  const token = localStorage.getItem('zb_auth_token') || '';
  if (!rawUrl) return '';
  if (!token || rawUrl.includes('token=')) return rawUrl;
  const sep = rawUrl.includes('?') ? '&' : '?';
  return `${rawUrl}${sep}token=${encodeURIComponent(token)}`;
}

const MAX_CHAT_FILE_BYTES = 5 * 1024 * 1024;

export const TeamMessagingPage: React.FC<TeamMessagingPageProps> = ({ onNavigateTo }) => {
  const { user, canManageTrips } = useAuth();
  const {
    connectionState,
    messages,
    loadingMessages,
    onlineUsers,
    setChatTabActive,
    refreshMessages,
    sendMessage,
    pinMessage,
    deleteMessage,
    pruneOldMessages,
  } = useRealtime();

  const [filterMode, setFilterMode] = useState<'ALL' | 'URGENT'>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showOnlinePopover, setShowOnlinePopover] = useState<boolean>(false);

  // Composer state
  const [draftText, setDraftText] = useState<string>('');
  const [priority, setPriority] = useState<TeamMessagePriority>('normal');
  const [pinOnSend, setPinOnSend] = useState<boolean>(false);
  const [selectedSlotId, setSelectedSlotId] = useState<string>('');
  const [timeSlots, setTimeSlots] = useState<RouteTimeSchedule[]>([]);
  const [sending, setSending] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Attachment & Lightbox State
  const [pendingAttachment, setPendingAttachment] = useState<TeamMessageAttachment | null>(null);
  const [uploadingFile, setUploadingFile] = useState<boolean>(false);
  const [lightboxMedia, setLightboxMedia] = useState<{
    url: string;
    fileName: string;
  } | null>(null);

  // Prune Previous Dates Confirmation State
  const [confirmPruneOpen, setConfirmPruneOpen] = useState<boolean>(false);
  const [pruningOld, setPruningOld] = useState<boolean>(false);

  // Direct Trip Chart Share Modal (JPG / PNG only <= 5MB)
  const [chartShareOpen, setChartShareOpen] = useState<boolean>(false);
  const [chartSummaries, setChartSummaries] = useState<TripChartDateSummary[]>([]);
  const [loadingChartsList, setLoadingChartsList] = useState<boolean>(false);
  const [shareChartDate, setShareChartDate] = useState<string>(() => getTodayDhakaDateKey());
  const [shareChartFormat, setShareChartFormat] = useState<'jpeg' | 'png'>('png');
  const [shareChartNote, setShareChartNote] = useState<string>('');
  const [sharingChart, setSharingChart] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  // Mark chat tab active while mounted so unread count stays cleared
  useEffect(() => {
    setChatTabActive(true);
    return () => {
      setChatTabActive(false);
    };
  }, [setChatTabActive]);

  // Load route time slots for optional route/time tag attachment
  useEffect(() => {
    api
      .getTimeSchedules()
      .then((res) => {
        if (Array.isArray(res.schedules)) {
          setTimeSlots(res.schedules);
        }
      })
      .catch(() => {});
  }, []);

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, filterMode]);

  const pinnedMessages = useMemo(
    () => messages.filter((m) => m.isPinned),
    [messages]
  );

  const filteredMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return messages.filter((m) => {
      if (filterMode === 'URGENT' && m.priority !== 'urgent') return false;
      if (q) {
        const hay = `${m.senderName} ${m.senderRoleLabel || ''} ${m.text} ${m.routeName || ''} ${m.tripTime || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [messages, filterMode, searchQuery]);

  const showSuccessToast = (msg: string) => {
    setSuccessMsg(msg);
    window.setTimeout(() => {
      setSuccessMsg((cur) => (cur === msg ? '' : cur));
    }, 4500);
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (e.target) e.target.value = '';
    if (!file) return;

    setErrorMsg('');
    if (file.size > MAX_CHAT_FILE_BYTES) {
      setErrorMsg('ফাইলের সাইজ সর্বোচ্চ ৫ MB এর মধ্যে হতে হবে।');
      return;
    }

    setUploadingFile(true);
    try {
      const res = await api.uploadTeamChatFile({ file });
      setPendingAttachment(res.attachment);
    } catch (err: any) {
      setErrorMsg(err?.message || 'ফাইল আপলোড করা যায়নি।');
    } finally {
      setUploadingFile(false);
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = draftText.trim();
    if (!trimmed && !pendingAttachment) return;

    setErrorMsg('');
    setSending(true);
    try {
      const taggedSlot = timeSlots.find((s) => s.id === selectedSlotId);
      await sendMessage({
        text: trimmed || (pendingAttachment ? pendingAttachment.fileName : ''),
        priority,
        isPinned: canManageTrips && priority === 'urgent' && pinOnSend,
        routeId: taggedSlot?.routeId,
        routeName: taggedSlot?.routeName,
        tripTime: taggedSlot?.departureTime,
        attachment: pendingAttachment || undefined,
      });
      setDraftText('');
      setPendingAttachment(null);
      setPinOnSend(false);
    } catch (err: any) {
      setErrorMsg(err?.message || 'মেসেজ পাঠানো যায়নি।');
    } finally {
      setSending(false);
    }
  };

  const handleOpenTripChartShareModal = async () => {
    setChartShareOpen(true);
    setLoadingChartsList(true);
    setErrorMsg('');
    try {
      const res = await api.getSavedTripCharts();
      const summaries = res?.summaries || [];
      setChartSummaries(summaries);
      if (summaries.length > 0 && !summaries.some((s) => s.date === shareChartDate)) {
        setShareChartDate(summaries[0].date);
      }
    } catch {
      // Allow manual date entry even if list load fails
    } finally {
      setLoadingChartsList(false);
    }
  };

  const handleShareTripChartImage = async (e: React.FormEvent) => {
    e.preventDefault();
    setSharingChart(true);
    setErrorMsg('');
    try {
      const [chartRes, tmplRes, schRes, rRes, vRes] = await Promise.all([
        api.getSavedTripChartByDate(shareChartDate).catch(() => ({ chart: null })),
        api.getTripChartTemplate().catch(() => ({ template: { sections: [] } })),
        api.getSchedules({ date: shareChartDate, direction: 'UP', exactDateOnly: true }).catch(() => ({ schedules: [] })),
        api.getRoutes().catch(() => ({ routes: [] })),
        api.getVehicles().catch(() => ({ vehicles: [] })),
      ]);

      const savedChart = chartRes?.chart || null;
      const sections =
        savedChart?.sections && savedChart.sections.length > 0
          ? savedChart.sections
          : tmplRes?.template?.sections || [];
      const routes = Array.isArray((rRes as any)?.routes) ? (rRes as any).routes : [];
      const vehicles = Array.isArray((vRes as any)?.vehicles) ? (vRes as any).vehicles : [];
      const schedulesForDate = schRes?.schedules || [];

      const exported = await renderSavedTripChartToImageFile({
        date: shareChartDate,
        sections,
        savedChart,
        routes,
        vehicles,
        schedulesForDate,
        companyName: user?.company?.name || user?.companyName || 'ডিজিটাল ট্রিপ চার্ট',
        companyLogo: user?.company?.logoUrl,
        format: shareChartFormat,
      });

      const uploadRes = await api.uploadTeamChatFile({
        fileName: exported.fileName,
        mimeType: exported.mimeType,
        base64Data: exported.base64Data,
        kind: 'trip_chart_image',
        chartDate: shareChartDate,
      });

      const defaultNote = `ডিজিটাল আপ ট্রিপ চার্ট — ${formatBengaliDate(shareChartDate)} (${toBengaliDigits(
        exported.totalRows
      )} টি ট্রিপ)`;
      await sendMessage({
        text: shareChartNote.trim() || defaultNote,
        priority: 'normal',
        attachment: uploadRes.attachment,
      });

      setChartShareOpen(false);
      setShareChartNote('');
      showSuccessToast('ট্রিপ চার্টের ছবি সফলভাবে গ্রুপ মেসেজে শেয়ার করা হয়েছে!');
    } catch (err: any) {
      setErrorMsg(err?.message || 'ট্রিপ চার্ট ছবি হিসেবে তৈরি বা শেয়ার করা যায়নি।');
    } finally {
      setSharingChart(false);
    }
  };

  const handlePrunePreviousDates = async () => {
    setPruningOld(true);
    setErrorMsg('');
    try {
      const res = await pruneOldMessages();
      setConfirmPruneOpen(false);
      showSuccessToast(
        res.deletedCount > 0
          ? `আগের তারিখের ${toBengaliDigits(res.deletedCount)}টি মেসেজ ডাটাবেইজ থেকে স্থায়ীভাবে মুছে ফেলা হয়েছে।`
          : 'আগের তারিখের কোনো পুরনো মেসেজ পাওয়া যায়নি।'
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'আগের চ্যাট মুছে ফেলা যায়নি।');
    } finally {
      setPruningOld(false);
    }
  };

  const applyQuickChip = (chip: (typeof QUICK_FIELD_CHIPS)[number]) => {
    setDraftText((prev) => (prev.trim() ? `${prev.trim()} — ${chip.text}` : chip.text));
    if (chip.priority === 'urgent') {
      setPriority('urgent');
    }
  };

  const handlePinToggle = async (msg: TeamMessage) => {
    try {
      await pinMessage(msg.id, !msg.isPinned);
    } catch (err: any) {
      setErrorMsg(err?.message || 'পিন আপডেট করা যায়নি।');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteMessage(id);
      setConfirmDeleteId(null);
    } catch (err: any) {
      setErrorMsg(err?.message || 'মেসেজ মুছে ফেলা যায়নি।');
    }
  };

  const statusBadge = (() => {
    if (connectionState === 'connected') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-[#22ff66] dark:border-emerald-700/60 whitespace-nowrap">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          লাইভ সংযুক্ত
        </span>
      );
    }
    if (connectionState === 'connecting') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-extrabold bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700/60 whitespace-nowrap">
          <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping" />
          সংযোগ হচ্ছে...
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-extrabold bg-slate-100 text-slate-600 border border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600 whitespace-nowrap">
        <span className="w-2 h-2 rounded-full bg-rose-500" />
        অফলাইন / পুনঃসংযোগ
      </span>
    );
  })();

  return (
    <div className="flex flex-col h-[calc(100dvh-132px)] lg:h-[calc(100dvh-86px)] min-h-[460px] gap-2.5">
      {/* Top Group Header Bar */}
      <div className="vms-seatplan-route-card rounded-2xl shrink-0 relative">
        <div className="vms-seatplan-route-header justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl vms-bevel-btn flex items-center justify-center shrink-0">
              <MessageSquare className="w-5 h-5 text-[#1d4ed8] dark:text-[#00f0ff]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                  টিম গ্রুপ মেসেজিং ও জরুরি সতর্কবার্তা
                </h2>
                {statusBadge}
              </div>
              <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 truncate">
                অফিস, কাউন্টার, সুপারভাইজার ও ড্রাইভার — সবাই এক গ্রুপে রিয়েল-টাইম যোগাযোগ
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap shrink-0">
            <button
              type="button"
              onClick={() => setShowOnlinePopover((p) => !p)}
              className="vms-bevel-btn min-h-[36px] px-2.5 py-1 rounded-xl text-xs font-extrabold text-emerald-700 dark:text-[#22ff66] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Users className="w-3.5 h-3.5" />
              <span className="font-mono tabular-nums">
                অনলাইন: {toBengaliDigits(onlineUsers.length)} জন
              </span>
            </button>

            <button
              type="button"
              onClick={refreshMessages}
              className="vms-bevel-btn min-h-[36px] px-2.5 py-1 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              title="মেসেজ রিফ্রেশ করুন"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingMessages ? 'animate-spin' : ''}`} />
            </button>

            {onNavigateTo && (
              <button
                type="button"
                onClick={() => onNavigateTo('time_management')}
                className="vms-bevel-btn min-h-[36px] px-2.5 py-1 rounded-xl text-xs font-extrabold text-[#1d4ed8] dark:text-[#5ceeff] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <Clock className="w-3.5 h-3.5" />
                সময়সূচি
              </button>
            )}

            {canManageTrips && (
              <button
                type="button"
                onClick={() => setConfirmPruneOpen((v) => !v)}
                className="vms-bevel-btn min-h-[36px] px-2.5 py-1 rounded-xl text-xs font-extrabold text-rose-600 dark:text-rose-400 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                title="আজকের আগে সব পুরনো তারিখের চ্যাট ও ফাইল মুছে ফেলুন"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>আগের চ্যাট মুছুন</span>
              </button>
            )}
          </div>
        </div>

        {/* Confirm 1-Click Previous Dates Purge */}
        {confirmPruneOpen && canManageTrips && (
          <div className="px-3 py-2.5 border-t border-rose-200 dark:border-rose-900/60 bg-rose-50/90 dark:bg-rose-950/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="text-xs font-bold text-rose-900 dark:text-rose-200">
              আজকের ({formatBengaliDate(getTodayDhakaDateKey())}) আগের সকল তারিখের চ্যাট মেসেজ ও আপলোড করা ফাইল ডাটাবেইজ থেকে স্থায়ীভাবে মুছে যাবে।
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={pruningOld}
                onClick={() => setConfirmPruneOpen(false)}
                className="vms-bevel-btn px-3 py-1.5 rounded-lg text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={pruningOld}
                onClick={handlePrunePreviousDates}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{pruningOld ? 'মুছছে...' : 'নিশ্চিত মুছুন'}</span>
              </button>
            </div>
          </div>
        )}

        {successMsg && (
          <div className="px-3 py-2 border-t border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/50 text-xs font-extrabold text-emerald-700 dark:text-[#22ff66] flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {successMsg}
            </span>
            <button
              type="button"
              onClick={() => setSuccessMsg('')}
              className="p-0.5 rounded hover:bg-black/5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Online Presence Popover */}
        {showOnlinePopover && (
          <div className="px-3 py-2.5 border-t border-slate-200 dark:border-[#1c335a] bg-slate-50/90 dark:bg-[#091326]/90">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <Radio className="w-3.5 h-3.5 text-emerald-500" />
                বর্তমানে অনলাইনে সক্রিয় সদস্য ({toBengaliDigits(onlineUsers.length)})
              </span>
              <button
                type="button"
                onClick={() => setShowOnlinePopover(false)}
                className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {onlineUsers.length === 0 ? (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                বর্তমানে অন্য কোনো সদস্য অনলাইনে নেই।
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {onlineUsers.map((u) => (
                  <span
                    key={u.userId}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-[#2a4575] bg-white dark:bg-[#132544] text-[11px] font-bold text-slate-800 dark:text-white"
                  >
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    <span>{u.name}</span>
                    <span className="text-[10px] font-extrabold text-[#1d4ed8] dark:text-[#5ceeff]">
                      · {u.roleLabel}
                    </span>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Search + Filter Toolbar */}
        <div className="p-2 flex flex-col sm:flex-row sm:items-center gap-2 border-t border-slate-200/70 dark:border-[#1c335a]">
          <div className="vms-tab-group p-1 rounded-xl flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setFilterMode('ALL')}
              className={`px-3 py-1 rounded-lg text-xs font-extrabold whitespace-nowrap cursor-pointer ${
                filterMode === 'ALL' ? 'vms-tab-selected' : 'vms-tab-idle'
              }`}
            >
              সকল মেসেজ ({toBengaliDigits(messages.length)})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('URGENT')}
              className={`px-3 py-1 rounded-lg text-xs font-extrabold whitespace-nowrap cursor-pointer inline-flex items-center gap-1 ${
                filterMode === 'URGENT' ? 'vms-tab-selected' : 'vms-tab-idle'
              }`}
            >
              <AlertTriangle className="w-3 h-3 text-rose-500" />
              শুধু জরুরি ({toBengaliDigits(messages.filter((m) => m.priority === 'urgent').length)})
            </button>
          </div>

          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="মেসেজ, নাম বা রুটের নাম দিয়ে খুঁজুন..."
              className="w-full h-8 pl-8 pr-3 rounded-xl border border-slate-300 dark:border-[#2a4575] bg-white dark:bg-[#0d1c36] text-xs font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
            />
          </div>
        </div>

        {/* Pinned Urgent Alerts Strip */}
        {pinnedMessages.length > 0 && (
          <div className="px-3 py-2 border-t border-rose-200 dark:border-rose-900/60 bg-rose-50/75 dark:bg-rose-950/35 space-y-1">
            <div className="text-[10.5px] font-extrabold text-rose-700 dark:text-rose-300 flex items-center gap-1">
              <Pin className="w-3 h-3" />
              পিন করা জরুরি সতর্কবার্তা ({toBengaliDigits(pinnedMessages.length)})
            </div>
            {pinnedMessages.slice(-2).map((pm) => (
              <div
                key={pm.id}
                className="flex items-start justify-between gap-2 text-xs font-bold text-slate-900 dark:text-white"
              >
                <div className="min-w-0 flex-1">
                  <span className="text-rose-700 dark:text-rose-300 font-extrabold mr-1.5">
                    [{pm.senderName}]:
                  </span>
                  <span>{pm.text}</span>
                </div>
                {canManageTrips && (
                  <button
                    type="button"
                    onClick={() => handlePinToggle(pm)}
                    className="no-bevel p-1 rounded text-rose-600 dark:text-rose-300 hover:bg-rose-200/50 dark:hover:bg-rose-900/50 shrink-0 cursor-pointer"
                    title="আনপিন করুন"
                  >
                    <PinOff className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Message Stream Area */}
      <div className="flex-1 min-h-0 vms-seatplan-route-card rounded-2xl overflow-y-auto p-3 space-y-2.5">
        {loadingMessages && messages.length === 0 ? (
          <div className="space-y-2">
            {[1, 2, 3].map((k) => (
              <div key={k} className="vms-bevel-card rounded-xl p-3 animate-pulse space-y-1.5">
                <div className="h-3 w-32 bg-slate-200 dark:bg-slate-700 rounded" />
                <div className="h-4 w-64 bg-slate-200 dark:bg-slate-700 rounded" />
              </div>
            ))}
          </div>
        ) : filteredMessages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-8 px-4">
            <div className="w-12 h-12 rounded-2xl vms-bevel-btn flex items-center justify-center mb-2.5">
              <MessageSquare className="w-6 h-6 text-[#1d4ed8] dark:text-[#00f0ff]" />
            </div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              এখনো কোনো মেসেজ নেই
            </h3>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-300 mt-1 max-w-sm">
              নিচের বক্সে লিখে কোম্পানির সকল স্টাফ, কাউন্টার, সুপারভাইজার ও ড্রাইভারের সাথে তাৎক্ষণিক বার্তা বিনিময় করুন।
            </p>
          </div>
        ) : (
          filteredMessages.map((msg) => {
            const isOwn = msg.senderId === user?.id;
            const isUrgent = msg.priority === 'urgent';
            const canDelete = isOwn || canManageTrips;

            return (
              <div
                key={msg.id}
                className={`flex ${isOwn ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[92%] sm:max-w-[78%] rounded-2xl px-3.5 py-2.5 border shadow-xs space-y-1 ${
                    isUrgent
                      ? 'bg-rose-50 border-rose-300 dark:bg-rose-950/55 dark:border-rose-700/80'
                      : isOwn
                      ? 'bg-sky-50/90 border-sky-300 dark:bg-[#162d56] dark:border-[#00e5ff]/45'
                      : 'vms-bevel-card border-slate-200 dark:border-[#254173]'
                  }`}
                >
                  {/* Sender Header */}
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                      <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                        {msg.senderName}
                      </span>
                      <span className="text-[10.5px] font-extrabold text-[#1d4ed8] dark:text-[#5ceeff]">
                        · {msg.senderRoleLabel || msg.senderRole}
                      </span>
                      {isUrgent && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-extrabold">
                          <AlertTriangle className="w-2.5 h-2.5" />
                          জরুরি সতর্কতা
                        </span>
                      )}
                      {msg.isPinned && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-extrabold text-amber-700 dark:text-amber-300">
                          <Pin className="w-3 h-3" />
                          পিন্ড
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-[10.5px] font-mono tabular-nums font-bold text-slate-500 dark:text-slate-300">
                        {formatMessageDateGroup(msg.createdAt)} {formatMessageTime(msg.createdAt)}
                      </span>
                      {canManageTrips && (
                        <button
                          type="button"
                          onClick={() => handlePinToggle(msg)}
                          className="no-bevel p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 text-slate-500 dark:text-slate-300 cursor-pointer"
                          title={msg.isPinned ? 'আনপিন করুন' : 'পিন করুন'}
                        >
                          {msg.isPinned ? (
                            <PinOff className="w-3 h-3 text-amber-600" />
                          ) : (
                            <Pin className="w-3 h-3" />
                          )}
                        </button>
                      )}
                      {canDelete && (
                        confirmDeleteId === msg.id ? (
                          <button
                            type="button"
                            onClick={() => handleDelete(msg.id)}
                            className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-extrabold cursor-pointer"
                          >
                            মুছুন
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(msg.id)}
                            className="no-bevel p-1 rounded hover:bg-rose-100 dark:hover:bg-rose-950/60 text-slate-400 hover:text-rose-600 cursor-pointer"
                            title="মেসেজ মুছুন"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  {/* Route / Time Tag if present */}
                  {(msg.routeName || msg.tripTime) && (
                    <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/80 dark:bg-[#091326]/80 border border-slate-200 dark:border-[#2a4575] text-[10.5px] font-bold text-[#15803d] dark:text-[#22ff66]">
                      <Tag className="w-3 h-3" />
                      <span>{msg.routeName}</span>
                      {msg.tripTime && (
                        <span className="font-mono tabular-nums">· {msg.tripTime}</span>
                      )}
                    </div>
                  )}

                  {/* Body Text */}
                  {msg.text && (
                    <p className="text-xs sm:text-[13px] font-semibold text-slate-900 dark:text-slate-100 whitespace-pre-wrap break-words leading-relaxed">
                      {msg.text}
                    </p>
                  )}

                  {/* Attachment Preview (JPG / PNG / Trip Chart Image / PDF) */}
                  {msg.attachment && (() => {
                    const att = msg.attachment;
                    const mediaUrl = getAuthenticatedMediaUrl(att.url);
                    const isPdf = att.mimeType === 'application/pdf' || att.kind === 'pdf';

                    if (isPdf) {
                      return (
                        <div className="mt-1.5 rounded-xl border border-slate-200 dark:border-[#2a4575] bg-white/90 dark:bg-[#091326] p-2.5 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="w-8 h-8 rounded-lg bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-300 flex items-center justify-center shrink-0">
                              <FileText className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                                {att.fileName}
                              </div>
                              <div className="text-[10px] font-mono text-slate-500">
                                PDF · {formatBytesLabel(att.sizeBytes)}
                              </div>
                            </div>
                          </div>
                          <a
                            href={mediaUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            download={att.fileName}
                            className="px-2.5 py-1 rounded-lg bg-[#1d4ed8] hover:bg-[#1e40af] text-white text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0"
                          >
                            <Download className="w-3 h-3" />
                            <span>ডাউনলোড</span>
                          </a>
                        </div>
                      );
                    }

                    return (
                      <div className="mt-1.5 space-y-1">
                        {att.kind === 'trip_chart_image' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-[#22ff66] text-[10px] font-extrabold">
                            <Calendar className="w-3 h-3" />
                            ট্রিপ চার্ট {att.chartDate ? `(${formatBengaliDate(att.chartDate)})` : ''}
                          </span>
                        )}
                        <div className="relative group rounded-xl overflow-hidden border border-slate-200 dark:border-[#2a4575] bg-white">
                          <img
                            src={mediaUrl}
                            alt={att.fileName}
                            loading="lazy"
                            onClick={() => setLightboxMedia({ url: mediaUrl, fileName: att.fileName })}
                            className="max-h-72 w-auto object-contain mx-auto cursor-pointer"
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[10.5px] text-slate-500 dark:text-slate-300">
                          <span className="truncate font-mono">{att.fileName} · {formatBytesLabel(att.sizeBytes)}</span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setLightboxMedia({ url: mediaUrl, fileName: att.fileName })}
                              className="px-2 py-0.5 rounded bg-slate-100 dark:bg-[#091326] hover:bg-slate-200 font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <ZoomIn className="w-3 h-3" />
                              বড় করে দেখুন
                            </button>
                            <a
                              href={mediaUrl}
                              download={att.fileName}
                              className="px-2 py-0.5 rounded bg-[#1d4ed8] text-white font-bold inline-flex items-center gap-1"
                            >
                              <Download className="w-3 h-3" />
                              সেভ
                            </a>
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>
            );
          })
        )}
        <div ref={listEndRef} />
      </div>

      {/* Bottom Message Composer */}
      <form
        onSubmit={handleSend}
        className="vms-seatplan-route-card rounded-2xl p-2.5 sm:p-3 space-y-2 shrink-0"
      >
        {errorMsg && (
          <div className="text-[11px] font-bold text-rose-600 dark:text-rose-300 px-1">
            {errorMsg}
          </div>
        )}

        {/* Quick Status Preset Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {QUICK_FIELD_CHIPS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={() => applyQuickChip(chip)}
              className="vms-bevel-btn px-2.5 py-1 rounded-lg text-[11px] font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
            >
              + {chip.label}
            </button>
          ))}
        </div>

        {/* Priority + Route Tag Bar */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="vms-tab-group p-0.5 rounded-xl flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setPriority('normal')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold whitespace-nowrap cursor-pointer ${
                priority === 'normal' ? 'vms-tab-selected' : 'vms-tab-idle'
              }`}
            >
              সাধারণ মেসেজ
            </button>
            <button
              type="button"
              onClick={() => setPriority('urgent')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold whitespace-nowrap cursor-pointer inline-flex items-center gap-1 ${
                priority === 'urgent'
                  ? 'bg-rose-600 text-white border border-rose-500'
                  : 'vms-tab-idle text-rose-600 dark:text-rose-300'
              }`}
            >
              <AlertTriangle className="w-3 h-3" />
              জরুরি সতর্কবার্তা
            </button>
          </div>

          {canManageTrips && priority === 'urgent' && (
            <label className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-rose-700 dark:text-rose-300 cursor-pointer">
              <input
                type="checkbox"
                checked={pinOnSend}
                onChange={(e) => setPinOnSend(e.target.checked)}
                className="rounded border-rose-400"
              />
              উপরে পিন করে রাখুন
            </label>
          )}

          {timeSlots.length > 0 && (
            <select
              value={selectedSlotId}
              onChange={(e) => setSelectedSlotId(e.target.value)}
              className="h-8 px-2 rounded-xl border border-slate-300 dark:border-[#2a4575] bg-white dark:bg-[#0d1c36] text-[11px] font-bold text-slate-700 dark:text-slate-200 max-w-full sm:max-w-[260px]"
            >
              <option value="">রুট / ট্রিপ ট্যাগ (ঐচ্ছিক)</option>
              {timeSlots.map((slot) => (
                <option key={slot.id} value={slot.id}>
                  {slot.routeName} ({slot.direction === 'UP' ? 'আপ' : 'ডাউন'}) · {slot.departureTime}
                </option>
              ))}
            </select>
          )}

          {/* File Upload (JPG/PNG/PDF <=5MB) + Direct Trip Chart JPG/PNG Share */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf"
            onChange={handleFileSelected}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploadingFile || sending}
            onClick={() => fileInputRef.current?.click()}
            className="vms-bevel-btn h-8 px-2.5 rounded-xl text-[11px] font-extrabold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            title="সর্বোচ্চ ৫ MB পর্যন্ত JPG, PNG বা PDF আপলোড করুন"
          >
            <Paperclip className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#5ceeff]" />
            <span>{uploadingFile ? 'আপলোড হচ্ছে...' : 'ছবি / PDF (≤5MB)'}</span>
          </button>

          <button
            type="button"
            disabled={sending}
            onClick={handleOpenTripChartShareModal}
            className="vms-bevel-btn h-8 px-2.5 rounded-xl text-[11px] font-extrabold text-emerald-700 dark:text-[#22ff66] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            title="সেভ করা ট্রিপ চার্ট সরাসরি JPG বা PNG ছবি হিসেবে পাঠান"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>ট্রিপ চার্ট (JPG/PNG)</span>
          </button>
        </div>

        {/* Pending Attachment Preview Pill */}
        {pendingAttachment && (
          <div className="px-2.5 py-1.5 rounded-xl bg-sky-50 dark:bg-[#0d1c36] border border-sky-200 dark:border-[#2a4575] flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              {pendingAttachment.mimeType === 'application/pdf' ? (
                <FileText className="w-4 h-4 text-rose-600 shrink-0" />
              ) : (
                <ImageIcon className="w-4 h-4 text-[#1d4ed8] dark:text-[#5ceeff] shrink-0" />
              )}
              <span className="font-bold text-slate-900 dark:text-white truncate">
                {pendingAttachment.fileName}
              </span>
              <span className="text-[10.5px] font-mono text-slate-500 shrink-0">
                ({formatBytesLabel(pendingAttachment.sizeBytes)})
              </span>
            </div>
            <button
              type="button"
              onClick={() => setPendingAttachment(null)}
              className="p-1 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-950/60 text-rose-600 cursor-pointer shrink-0"
              title="সংযুক্তি সরান"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Textarea + 44px Touch Send Button */}
        <div className="flex items-end gap-2">
          <textarea
            rows={1}
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder={
              priority === 'urgent'
                ? 'জরুরি সতর্কবার্তা লিখুন (সবাইকে সাথে সাথে নোটিফাই করবে)...'
                : 'টিম গ্রুপে মেসেজ লিখুন...'
            }
            className="flex-1 min-h-[44px] max-h-24 px-3 py-2.5 rounded-xl border border-slate-300 dark:border-[#2a4575] bg-white dark:bg-[#091326] text-xs sm:text-sm font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 resize-none"
          />
          <button
            type="submit"
            disabled={sending || uploadingFile || (!draftText.trim() && !pendingAttachment)}
            className={`min-h-[44px] px-4 rounded-xl text-white text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
              priority === 'urgent'
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-[#15803d] hover:bg-[#166534]'
            }`}
          >
            <Send className="w-4 h-4" />
            <span>পাঠান</span>
          </button>
        </div>
      </form>

      {/* Trip Chart JPG / PNG Direct Share Modal */}
      {chartShareOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md bg-white dark:bg-[#0f1d36] rounded-t-2xl sm:rounded-2xl border border-[#b6c5d8] dark:border-[#2a4575] shadow-2xl overflow-hidden">
            <div className="vms-bevel-header px-4 py-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-[#15803d] dark:text-[#22ff66]" />
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  গ্রুপে ট্রিপ চার্ট ছবি শেয়ার (JPG / PNG)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setChartShareOpen(false)}
                className="p-1.5 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 text-slate-600 dark:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleShareTripChartImage} className="p-4 space-y-3 text-slate-900 dark:text-slate-100">
              <div>
                <label className="block text-xs font-extrabold mb-1">
                  চার্টের তারিখ নির্বাচন করুন *
                </label>
                <DateInput
                  value={shareChartDate}
                  onChange={(e) => setShareChartDate(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl border border-slate-300 dark:border-[#2a4575] bg-white dark:bg-[#071124] text-xs font-mono font-bold"
                />
              </div>

              {loadingChartsList ? (
                <div className="text-[11px] font-semibold text-slate-500">
                  সেভ করা চার্ট তালিকা লোড হচ্ছে...
                </div>
              ) : chartSummaries.length > 0 ? (
                <div>
                  <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    সাম্প্রতিক সেভ করা চার্ট:
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                    {chartSummaries.slice(0, 8).map((s) => (
                      <button
                        key={s.date}
                        type="button"
                        onClick={() => setShareChartDate(s.date)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer border ${
                          shareChartDate === s.date
                            ? 'bg-[#1d4ed8] text-white border-[#1d4ed8]'
                            : 'vms-bevel-btn text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {formatBengaliDate(s.date)} ({toBengaliDigits(s.createdCount || s.filledCount)} ট্রিপ)
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              <div>
                <label className="block text-xs font-extrabold mb-1">
                  ইমেজ ফরম্যাট (সর্বোচ্চ ৫ MB)
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setShareChartFormat('png')}
                    className={`py-2 rounded-xl border text-xs font-extrabold cursor-pointer ${
                      shareChartFormat === 'png'
                        ? 'bg-emerald-600 text-white border-emerald-700'
                        : 'vms-bevel-btn text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    PNG ফরম্যাট (স্পষ্ট টেক্সট)
                  </button>
                  <button
                    type="button"
                    onClick={() => setShareChartFormat('jpeg')}
                    className={`py-2 rounded-xl border text-xs font-extrabold cursor-pointer ${
                      shareChartFormat === 'jpeg'
                        ? 'bg-[#1d4ed8] text-white border-[#1d4ed8]'
                        : 'vms-bevel-btn text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    JPG ফরম্যাট (হালকা সাইজ)
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-extrabold mb-1">
                  সাথে সংক্ষিপ্ত নোট (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  value={shareChartNote}
                  onChange={(e) => setShareChartNote(e.target.value)}
                  placeholder="যেমন: আজকের সকালের চূড়ান্ত আপ ট্রিপ চার্ট"
                  className="w-full h-9 px-3 rounded-xl border border-slate-300 dark:border-[#2a4575] bg-white dark:bg-[#071124] text-xs font-semibold"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setChartShareOpen(false)}
                  className="vms-bevel-btn px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={sharingChart}
                  className="px-4 py-2 rounded-xl bg-[#15803d] hover:bg-[#166534] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-55"
                >
                  <Send className="w-4 h-4" />
                  <span>{sharingChart ? 'তৈরি ও পাঠানো হচ্ছে...' : 'গ্রুপে পাঠান'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Full-Screen Image Lightbox Modal */}
      {lightboxMedia && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex flex-col items-center justify-center p-3 sm:p-6"
          onClick={() => setLightboxMedia(null)}
        >
          <div className="w-full max-w-4xl flex items-center justify-between gap-2 mb-2 text-white">
            <span className="text-xs sm:text-sm font-bold truncate">
              {lightboxMedia.fileName}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={lightboxMedia.url}
                download={lightboxMedia.fileName}
                onClick={(e) => e.stopPropagation()}
                className="px-3 py-1.5 rounded-lg bg-[#1d4ed8] text-white text-xs font-extrabold inline-flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" />
                <span>ডাউনলোড</span>
              </a>
              <button
                type="button"
                onClick={() => setLightboxMedia(null)}
                className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
          <img
            src={lightboxMedia.url}
            alt={lightboxMedia.fileName}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[82dvh] max-w-full rounded-xl object-contain bg-white"
          />
        </div>
      )}
    </div>
  );
};
