import React, { useState, useEffect } from 'react';
import { api } from '../services/api.ts';
import type {
  DemoButtonInfo,
  DemoPortalConfig,
  DemoTrialMode,
  SubscriptionInquiry,
  SubscriptionInquiryStatus,
} from '../types/index.ts';
import { formatBengaliDateTime, toBengaliDigits } from '../utils/formatters.ts';
import { buildWhatsAppUrl } from '../utils/whatsapp.ts';
import { downloadAdminGuideline, downloadEmployeeGuideline } from '../utils/demoGuidelines.ts';
import {
  Sparkles,
  Save,
  RefreshCw,
  Copy,
  Check,
  Clock,
  Phone,
  MessageCircle,
  BookOpen,
  Download,
  CheckCircle,
  AlertTriangle,
  Trash2,
  Inbox,
  Send,
  ExternalLink,
  Database,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';

interface DeveloperDemoPortalManagerProps {
  mode: 'demo_settings' | 'inbox';
  config: DemoPortalConfig | null;
  inquiries: SubscriptionInquiry[];
  loadingData: boolean;
  onConfigUpdated: (nextConfig: DemoPortalConfig) => void;
  onRefreshAll: () => Promise<void>;
  onNotifySuccess: (msg: string) => void;
  onNotifyError: (msg: string) => void;
}

const TRIAL_MODE_OPTIONS: Array<{ value: DemoTrialMode; label: string; hint: string }> = [
  { value: '3_days', label: '৩ দিনের ফ্রি ট্রায়াল', hint: 'প্রথম ভিজিট থেকে ৭২ ঘণ্টা সক্রিয় থাকবে' },
  { value: '1_hour', label: '১ ঘণ্টার ফ্রি ট্রায়াল', hint: 'প্রথম ভিজিট থেকে ৬০ মিনিট সক্রিয় থাকবে' },
  { value: 'unlimited', label: 'ডেমো কোম্পানি (সীমাহীন)', hint: 'কোনো টাইম লিমিট ছাড়াই ডেমো চালু থাকবে' },
];

export const DeveloperDemoPortalManager: React.FC<DeveloperDemoPortalManagerProps> = ({
  mode,
  config,
  inquiries,
  loadingData,
  onConfigUpdated,
  onRefreshAll,
  onNotifySuccess,
  onNotifyError,
}) => {
  const [form, setForm] = useState<DemoPortalConfig>({
    enabled: true,
    demoSlug: 'transport-org',
    externalUrl: 'https://data-cord-bus-counter-1766.ai.studio/?company=transport-org',
    buttonLabel: 'ডেমো কোম্পানি',
    trialDurationMode: '3_days',
    ownerName: '',
    ownerPhone: '',
    whatsappNumber: '',
    subscriptionOfferNote: '',
    customAdminGuideNote: '',
    customEmployeeGuideNote: '',
  });
  const [savingConfig, setSavingConfig] = useState(false);
  const [seedingDemo, setSeedingDemo] = useState(false);
  const [demoButtons, setDemoButtons] = useState<DemoButtonInfo[]>([]);
  const [copiedKey, setCopiedKey] = useState<'local' | 'external' | null>(null);

  // Inbox filters & inline delete confirmation
  const [statusFilter, setStatusFilter] = useState<'all' | SubscriptionInquiryStatus>('all');
  const [updatingInquiryId, setUpdatingInquiryId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (config) {
      setForm({
        enabled: Boolean(config.enabled),
        demoSlug: config.demoSlug || 'transport-org',
        externalUrl:
          config.externalUrl || 'https://data-cord-bus-counter-1766.ai.studio/?company=transport-org',
        buttonLabel: config.buttonLabel || 'ডেমো কোম্পানি',
        trialDurationMode: config.trialDurationMode || '3_days',
        ownerName: config.ownerName || '',
        ownerPhone: config.ownerPhone || '',
        whatsappNumber: config.whatsappNumber || '',
        subscriptionOfferNote: config.subscriptionOfferNote || '',
        customAdminGuideNote: config.customAdminGuideNote || '',
        customEmployeeGuideNote: config.customEmployeeGuideNote || '',
      });
    }
  }, [config]);

  const localDemoUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?company=${encodeURIComponent(form.demoSlug || 'transport-org')}`
      : `/?company=${encodeURIComponent(form.demoSlug || 'transport-org')}`;

  const handleCopy = async (text: string, key: 'local' | 'external') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {}
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const res = await api.updateDemoPortalConfig(form);
      if (res.config) {
        onConfigUpdated(res.config);
      }
      onNotifySuccess('ডেমো পোর্টাল, ট্রায়াল মেয়াদ, কন্টাক্ট ও গাইডলাইন সেটিংস সংরক্ষণ হয়েছে!');
    } catch (err: any) {
      onNotifyError(err?.message || 'সেটিংস সংরক্ষণ করতে সমস্যা হয়েছে।');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSeedDemo = async () => {
    setSeedingDemo(true);
    try {
      const res = await api.seedDemoCompany();
      setDemoButtons(res.buttons || []);
      await onRefreshAll();
      onNotifySuccess('ডেমো কোম্পানি (transport-org) এর নমুনা রুট, ট্রিপ, কাউন্টার ও ৬টি লগইন অ্যাকাউন্ট যাচাই ও প্রস্তুত করা হয়েছে!');
    } catch (err: any) {
      onNotifyError(err?.message || 'ডেমো ডাটা সিড করতে সমস্যা হয়েছে।');
    } finally {
      setSeedingDemo(false);
    }
  };

  const handleStatusChange = async (id: string, status: SubscriptionInquiryStatus) => {
    setUpdatingInquiryId(id);
    try {
      await api.updateSubscriptionInquiryStatus(id, status);
      await onRefreshAll();
      onNotifySuccess(
        status === 'confirmed'
          ? 'গ্রাহকের আবেদন "কনফার্মড" হিসেবে চিহ্নিত হয়েছে।'
          : status === 'contacted'
          ? '"যোগাযোগ হয়েছে" স্ট্যাটাস আপডেট হয়েছে।'
          : 'স্ট্যাটাস আপডেট হয়েছে।'
      );
    } catch (err: any) {
      onNotifyError(err?.message || 'স্ট্যাটাস আপডেট ব্যর্থ হয়েছে।');
    } finally {
      setUpdatingInquiryId(null);
    }
  };

  const handleDeleteInquiry = async (id: string) => {
    setDeletingId(id);
    try {
      await api.deleteSubscriptionInquiry(id);
      setConfirmDeleteId(null);
      await onRefreshAll();
      onNotifySuccess('ইনবক্স মেসেজটি মুছে ফেলা হয়েছে।');
    } catch (err: any) {
      onNotifyError(err?.message || 'মেসেজ মুছে ফেলা যায়নি।');
    } finally {
      setDeletingId(null);
    }
  };

  if (mode === 'demo_settings') {
    return (
      <div className="space-y-3">
        {/* Link & Quick Actions Banner */}
        <div className="bg-white dark:bg-[#0e1b33] rounded-xl border border-slate-200 dark:border-[#1e3358] shadow-2xs p-3.5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div>
              <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[#1d4ed8] dark:text-[#5ceeff]" />
                <span>বিজ্ঞাপন ও ট্রায়াল ডেমো পোর্টাল লিংক</span>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-300 mt-0.5">
                সোশ্যাল মিডিয়া বিজ্ঞাপনে ব্যবহারের জন্য নির্ধারিত ডেমো লিংক, ইনস্টল বাটন ও গাইডলাইন এখানে নিয়ন্ত্রণ করুন
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleSeedDemo}
                disabled={seedingDemo}
                className="px-3 py-2 min-h-[40px] bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-[11px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Database className={`w-3.5 h-3.5 ${seedingDemo ? 'animate-spin' : ''}`} />
                <span>{seedingDemo ? 'যাচাই হচ্ছে...' : 'নমুনা ডাটা যাচাই / সিড'}</span>
              </button>

              <a
                href={`/?company=${encodeURIComponent(form.demoSlug || 'transport-org')}`}
                className="px-3 py-2 min-h-[40px] bg-[#eff6ff] dark:bg-[#172b52] hover:bg-[#dbeafe] dark:hover:bg-[#1e3a6d] text-[#1d4ed8] dark:text-[#5ceeff] border border-[#bfdbfe] dark:border-[#2e5596] rounded-lg text-[11px] font-bold flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>ডেমো পেইজ প্রিভিউ</span>
              </a>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-[11px]">
            <div className="p-2.5 rounded-lg bg-[#f8fafc] dark:bg-[#091428] border border-slate-200 dark:border-[#1e3358] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                  বর্তমান সাইটের ডেমো লিংক
                </div>
                <div className="font-mono text-slate-800 dark:text-[#ccf8ff] font-semibold truncate">
                  {localDemoUrl}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(localDemoUrl, 'local')}
                className="px-2.5 py-1.5 min-h-[36px] bg-white dark:bg-[#132648] border border-slate-200 dark:border-[#28477d] rounded-md text-[#1d4ed8] dark:text-[#5ceeff] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
              >
                {copiedKey === 'local' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'local' ? 'কপি হয়েছে' : 'কপি'}</span>
              </button>
            </div>

            <div className="p-2.5 rounded-lg bg-[#f8fafc] dark:bg-[#091428] border border-slate-200 dark:border-[#1e3358] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                  শেয়ারযোগ্য পাবলিক লিংক (External URL)
                </div>
                <div className="font-mono text-slate-800 dark:text-[#ccf8ff] font-semibold truncate">
                  {form.externalUrl}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(form.externalUrl, 'external')}
                className="px-2.5 py-1.5 min-h-[36px] bg-white dark:bg-[#132648] border border-slate-200 dark:border-[#28477d] rounded-md text-[#1d4ed8] dark:text-[#5ceeff] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
              >
                {copiedKey === 'external' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'external' ? 'কপি হয়েছে' : 'কপি'}</span>
              </button>
            </div>
          </div>

          {demoButtons.length > 0 && (
            <div className="p-2.5 rounded-lg bg-[#eff6ff] dark:bg-[#0b1830] border border-[#bfdbfe] dark:border-[#203c6e]">
              <div className="text-[11px] font-bold text-[#1e3a8a] dark:text-[#5ceeff] mb-2 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>সক্রিয় ডেমো বাটনসমূহ ({toBengaliDigits(demoButtons.length)}টি)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {demoButtons.map((b) => (
                  <div
                    key={b.slot}
                    className="px-2.5 py-2 rounded-lg bg-white dark:bg-[#112242] border border-slate-200 dark:border-[#24447c] flex items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 dark:text-white truncate">{b.label}</div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-300 truncate">
                        {b.roleLabel} · {b.loginId}
                      </div>
                    </div>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                        b.available
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-700'
                          : 'bg-red-50 text-red-700 border border-red-200'
                      }`}
                    >
                      {b.available ? 'প্রস্তুত' : 'অনুপস্থিত'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Main Config Form */}
        <form
          onSubmit={handleSaveConfig}
          className="bg-white dark:bg-[#0e1b33] rounded-xl border border-slate-200 dark:border-[#1e3358] shadow-2xs p-4 space-y-4"
        >
          {/* Enable + Button label + Trial duration */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-xl bg-[#f8fafc] dark:bg-[#091428] border border-slate-200 dark:border-[#1e3358] flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  লগইন পেইজে ডেমো বাটন
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  চালু থাকলে মূল লগইন স্ক্রিনে বাটন দেখাবে
                </div>
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={form.enabled}
                  onChange={(e) => setForm((p) => ({ ...p, enabled: e.target.checked }))}
                  className="w-5 h-5 accent-[#1d4ed8] cursor-pointer"
                />
                <span className="text-xs font-bold text-[#1d4ed8] dark:text-[#5ceeff]">
                  {form.enabled ? 'চালু' : 'বন্ধ'}
                </span>
              </label>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                ডেমো বাটনের নাম
              </label>
              <input
                type="text"
                value={form.buttonLabel}
                onChange={(e) => setForm((p) => ({ ...p, buttonLabel: e.target.value }))}
                placeholder="ডেমো কোম্পানি"
                className="w-full px-3 py-2.5 min-h-[44px] bg-[#f8fafc] dark:bg-[#091428] border border-slate-200 dark:border-[#24447c] rounded-xl text-xs font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                ডেমো কোম্পানি স্লাগ (Slug)
              </label>
              <input
                type="text"
                value={form.demoSlug}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    demoSlug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''),
                  }))
                }
                placeholder="transport-org"
                className="w-full px-3 py-2.5 min-h-[44px] bg-[#f8fafc] dark:bg-[#091428] border border-slate-200 dark:border-[#24447c] rounded-xl text-xs font-mono font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
              বিজ্ঞাপন ও শেয়ার লিংক (External URL)
            </label>
            <input
              type="url"
              value={form.externalUrl}
              onChange={(e) => setForm((p) => ({ ...p, externalUrl: e.target.value }))}
              placeholder="https://data-cord-bus-counter-1766.ai.studio/?company=transport-org"
              className="w-full px-3 py-2.5 min-h-[44px] bg-[#f8fafc] dark:bg-[#091428] border border-slate-200 dark:border-[#24447c] rounded-xl text-xs font-mono text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8]"
            />
          </div>

          {/* Trial Mode Selector */}
          <div>
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#5ceeff]" />
              <span>ফ্রি ট্রায়ালের মেয়াদ নির্বাচন করুন</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {TRIAL_MODE_OPTIONS.map((opt) => {
                const selected = form.trialDurationMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, trialDurationMode: opt.value }))}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer min-h-[44px] ${
                      selected
                        ? 'bg-[#eff6ff] dark:bg-[#16305c] border-[#1d4ed8] dark:border-[#5ceeff] ring-1 ring-[#1d4ed8]/30'
                        : 'bg-[#f8fafc] dark:bg-[#091428] border-slate-200 dark:border-[#1e3358] hover:border-slate-300'
                    }`}
                  >
                    <div className="text-xs font-black text-slate-900 dark:text-white">{opt.label}</div>
                    <div className="text-[10.5px] text-slate-500 dark:text-slate-300 mt-0.5">{opt.hint}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Owner Contact & Subscription Offer */}
          <div className="pt-2 border-t border-slate-200 dark:border-[#1e3358] space-y-3">
            <div className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
              <Phone className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#5ceeff]" />
              <span>আপনার যোগাযোগ ও সাবস্ক্রিপশন তথ্য (ডেমো পেইজ ও গাইডলাইনে দেখাবে)</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  আপনার নাম / প্রতিষ্ঠানের নাম
                </label>
                <input
                  type="text"
                  value={form.ownerName}
                  onChange={(e) => setForm((p) => ({ ...p, ownerName: e.target.value }))}
                  placeholder="যেমন: মো. জায়েম ভুইয়া"
                  className="w-full px-3 py-2.5 min-h-[44px] bg-[#f8fafc] dark:bg-[#091428] border border-slate-200 dark:border-[#24447c] rounded-xl text-xs text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  কল / মোবাইল নম্বর
                </label>
                <input
                  type="text"
                  value={form.ownerPhone}
                  onChange={(e) => setForm((p) => ({ ...p, ownerPhone: e.target.value }))}
                  placeholder="01711-000000"
                  className="w-full px-3 py-2.5 min-h-[44px] bg-[#f8fafc] dark:bg-[#091428] border border-slate-200 dark:border-[#24447c] rounded-xl text-xs font-mono text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  হোয়াটসঅ্যাপ নম্বর
                </label>
                <input
                  type="text"
                  value={form.whatsappNumber}
                  onChange={(e) => setForm((p) => ({ ...p, whatsappNumber: e.target.value }))}
                  placeholder="01711-000000"
                  className="w-full px-3 py-2.5 min-h-[44px] bg-[#f8fafc] dark:bg-[#091428] border border-slate-200 dark:border-[#24447c] rounded-xl text-xs font-mono text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                সাবস্ক্রিপশন অফার / প্যাকেজ নোট
              </label>
              <textarea
                rows={2}
                value={form.subscriptionOfferNote}
                onChange={(e) => setForm((p) => ({ ...p, subscriptionOfferNote: e.target.value }))}
                placeholder="মাসিক বা বাৎসরিক প্যাকেজের বিস্তারিত, ডিসকাউন্ট বা পেমেন্ট নির্দেশনা লিখুন..."
                className="w-full px-3 py-2 bg-[#f8fafc] dark:bg-[#091428] border border-slate-200 dark:border-[#24447c] rounded-xl text-xs text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8]"
              />
            </div>
          </div>

          {/* Custom Guide Notes */}
          <div className="pt-2 border-t border-slate-200 dark:border-[#1e3358] space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#5ceeff]" />
                <span>ডাউনলোডযোগ্য গাইডলাইনে নিজস্ব নোট যুক্ত করুন</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => downloadAdminGuideline(form)}
                  className="px-3 py-1.5 min-h-[38px] bg-[#eff6ff] dark:bg-[#172b52] hover:bg-[#dbeafe] text-[#1d4ed8] dark:text-[#5ceeff] border border-[#bfdbfe] dark:border-[#2e5596] rounded-lg text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>এডমিন গাইড টেস্ট</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadEmployeeGuideline(form)}
                  className="px-3 py-1.5 min-h-[38px] bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-700 rounded-lg text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>এম্প্লয়ী গাইড টেস্ট</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  এডমিন গাইডলাইন বিশেষ নির্দেশনা (ঐচ্ছিক)
                </label>
                <textarea
                  rows={3}
                  value={form.customAdminGuideNote}
                  onChange={(e) => setForm((p) => ({ ...p, customAdminGuideNote: e.target.value }))}
                  placeholder="এডমিন গাইডলাইনের ভেতরে মালিক/গ্রাহকের জন্য আলাদা কোনো নির্দেশনা দিতে চাইলে লিখুন..."
                  className="w-full px-3 py-2 bg-[#f8fafc] dark:bg-[#091428] border border-slate-200 dark:border-[#24447c] rounded-xl text-xs text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  এম্প্লয়ী গাইডলাইন বিশেষ নির্দেশনা (ঐচ্ছিক)
                </label>
                <textarea
                  rows={3}
                  value={form.customEmployeeGuideNote}
                  onChange={(e) => setForm((p) => ({ ...p, customEmployeeGuideNote: e.target.value }))}
                  placeholder="কাউন্টার মাস্টার, সুপারভাইজার, কো-অর্ডিনেটর বা ফুয়েল ম্যানেজারদের জন্য আলাদা কোনো নোট লিখুন..."
                  className="w-full px-3 py-2 bg-[#f8fafc] dark:bg-[#091428] border border-slate-200 dark:border-[#24447c] rounded-xl text-xs text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                />
              </div>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={savingConfig}
              className="w-full sm:w-auto px-6 py-3 min-h-[44px] bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-xl text-xs font-extrabold shadow-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              <span>{savingConfig ? 'সংরক্ষণ হচ্ছে...' : 'ডেমো সেটিংস সংরক্ষণ করুন'}</span>
            </button>
          </div>
        </form>
      </div>
    );
  }

  // Inbox Mode
  const newCount = inquiries.filter((i) => i.status === 'new').length;
  const contactedCount = inquiries.filter((i) => i.status === 'contacted').length;
  const confirmedCount = inquiries.filter((i) => i.status === 'confirmed').length;

  const filteredInquiries = inquiries.filter((item) =>
    statusFilter === 'all' ? true : item.status === statusFilter
  );

  return (
    <div className="space-y-3">
      {/* Filter Bar */}
      <div className="bg-white dark:bg-[#0e1b33] p-3 rounded-xl border border-slate-200 dark:border-[#1e3358] shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <Inbox className="w-4 h-4 text-[#1d4ed8] dark:text-[#5ceeff] shrink-0" />
          <div>
            <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
              সাবস্ক্রিপশন ও যোগাযোগ ইনবক্স
            </h3>
            <p className="text-[10.5px] text-slate-500 dark:text-slate-300">
              ডেমো ব্যবহারকারী বা বিজ্ঞাপন থেকে আসা সকল গ্রাহকের বার্তা
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all' as const, label: `সব (${toBengaliDigits(inquiries.length)})` },
            { id: 'new' as const, label: `নতুন (${toBengaliDigits(newCount)})` },
            { id: 'contacted' as const, label: `যোগাযোগ হয়েছে (${toBengaliDigits(contactedCount)})` },
            { id: 'confirmed' as const, label: `কনফার্মড (${toBengaliDigits(confirmedCount)})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-2.5 py-1.5 min-h-[36px] rounded-lg text-[11px] font-bold cursor-pointer border transition-colors ${
                statusFilter === tab.id
                  ? 'bg-[#1d4ed8] text-white border-[#1d4ed8]'
                  : 'bg-[#f8fafc] dark:bg-[#091428] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-[#24447c]'
              }`}
            >
              {tab.label}
            </button>
          ))}

          <button
            type="button"
            onClick={onRefreshAll}
            disabled={loadingData}
            className="p-2 min-h-[36px] min-w-[36px] rounded-lg bg-[#eff6ff] dark:bg-[#172b52] text-[#1d4ed8] dark:text-[#5ceeff] border border-[#bfdbfe] dark:border-[#2e5596] flex items-center justify-center cursor-pointer"
            title="রিফ্রেশ"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Inquiries List */}
      {filteredInquiries.length === 0 ? (
        <div className="bg-white dark:bg-[#0e1b33] p-10 text-center rounded-2xl border border-dashed border-slate-300 dark:border-[#24447c]">
          <Send className="w-10 h-10 text-[#93c5fd] mx-auto mb-2.5" />
          <div className="text-sm font-bold text-slate-700 dark:text-slate-200">
            ইনবক্সে এখনো কোনো মেসেজ আসেনি
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            ডেমো কোম্পানি পেইজ থেকে কেউ সাবস্ক্রিপশন অনুরোধ বা মেসেজ পাঠালে এখানে দেখতে পাবেন।
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredInquiries.map((inq) => {
            const waUrl = buildWhatsAppUrl(
              inq.whatsapp || inq.phone,
              `আসসালামু আলাইকুম ${inq.visitorName}, "${inq.companyName || 'আপনার পরিবহন'}" এর সফটওয়্যার সাবস্ক্রিপশন অনুরোধ (${inq.preferredPlan}) পেয়েছি।`
            );

            const statusBadge =
              inq.status === 'confirmed'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-700'
                : inq.status === 'contacted'
                ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-700'
                : 'bg-[#eff6ff] text-[#1d4ed8] border-[#bfdbfe] dark:bg-[#172b52] dark:text-[#5ceeff] dark:border-[#2e5596]';

            const statusText =
              inq.status === 'confirmed'
                ? 'কনফার্মড'
                : inq.status === 'contacted'
                ? 'যোগাযোগ হয়েছে'
                : 'নতুন মেসেজ';

            return (
              <div
                key={inq.id}
                className="bg-white dark:bg-[#0e1b33] rounded-xl border border-slate-200 dark:border-[#1e3358] shadow-2xs overflow-hidden flex flex-col justify-between"
              >
                <div className="p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
                        {inq.visitorName}
                      </div>
                      <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5 mt-0.5">
                        <Users className="w-3 h-3 text-[#1d4ed8] dark:text-[#5ceeff] shrink-0" />
                        <span className="truncate">{inq.companyName || 'কোম্পানির নাম উল্লেখ নেই'}</span>
                      </div>
                    </div>

                    <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold shrink-0 ${statusBadge}`}>
                      {statusText}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-[#091428] border border-slate-200 dark:border-[#24447c] text-slate-700 dark:text-[#ccf8ff] font-bold">
                      প্যাকেজ: {inq.preferredPlan}
                    </span>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400">
                      {formatBengaliDateTime(inq.createdAt)}
                    </span>
                  </div>

                  {inq.message && (
                    <div className="p-2.5 rounded-lg bg-[#f8fafc] dark:bg-[#091428] border border-slate-200 dark:border-[#1e3358] text-xs text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                      {inq.message}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <a
                      href={`tel:${inq.phone}`}
                      className="px-3 py-1.5 min-h-[38px] bg-[#eff6ff] dark:bg-[#172b52] hover:bg-[#dbeafe] text-[#1d4ed8] dark:text-[#5ceeff] border border-[#bfdbfe] dark:border-[#2e5596] rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 font-mono"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>{inq.phone}</span>
                    </a>

                    {waUrl && (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 min-h-[38px] bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-700 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>হোয়াটসঅ্যাপ</span>
                      </a>
                    )}
                  </div>
                </div>

                {/* Footer Status Actions */}
                <div className="px-3.5 py-2.5 bg-[#f8fafc] dark:bg-[#091428] border-t border-slate-200 dark:border-[#1e3358] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {inq.status !== 'contacted' && (
                      <button
                        type="button"
                        disabled={updatingInquiryId === inq.id}
                        onClick={() => handleStatusChange(inq.id, 'contacted')}
                        className="px-2.5 py-1.5 min-h-[36px] bg-white dark:bg-[#132648] hover:bg-amber-50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-700 rounded-lg text-[11px] font-bold cursor-pointer disabled:opacity-50"
                      >
                        যোগাযোগ হয়েছে
                      </button>
                    )}

                    {inq.status !== 'confirmed' && (
                      <button
                        type="button"
                        disabled={updatingInquiryId === inq.id}
                        onClick={() => handleStatusChange(inq.id, 'confirmed')}
                        className="px-2.5 py-1.5 min-h-[36px] bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle className="w-3.5 h-3.5" />
                        <span>কনফার্ম করুন</span>
                      </button>
                    )}
                  </div>

                  {confirmDeleteId === inq.id ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={deletingId === inq.id}
                        onClick={() => handleDeleteInquiry(inq.id)}
                        className="px-2.5 py-1.5 min-h-[36px] bg-red-600 hover:bg-red-700 text-white rounded-lg text-[11px] font-bold cursor-pointer disabled:opacity-50"
                      >
                        {deletingId === inq.id ? 'মুছছে...' : 'নিশ্চিত মুছুন'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="p-1.5 min-h-[36px] min-w-[36px] bg-white dark:bg-[#132648] border border-slate-200 dark:border-[#24447c] rounded-lg text-slate-600 dark:text-slate-300 cursor-pointer flex items-center justify-center"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(inq.id)}
                      className="p-2 min-h-[36px] min-w-[36px] text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer flex items-center justify-center"
                      title="মেসেজ মুছুন"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
