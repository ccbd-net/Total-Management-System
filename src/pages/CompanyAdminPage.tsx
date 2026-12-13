import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
import { api } from '../services/api.ts';
import type { Company, DemoPortalConfig, SubscriptionInquiry } from '../types/index.ts';
import { toBengaliDigits, formatBengaliDate, getTodayDhakaDate } from '../utils/formatters.ts';
import { useBrandLogoUrl } from '../utils/brandAssets.ts';
import { DateInput } from '../components/DateInput.tsx';
import { DeveloperDemoPortalManager } from '../components/DeveloperDemoPortalManager.tsx';
import {
  Building2,
  Inbox,
  Plus,
  Search,
  Edit,
  Trash2,
  Calendar,
  Clock,
  ShieldCheck,
  KeyRound,
  CheckCircle,
  AlertTriangle,
  RefreshCw,
  X,
  Phone,
  MapPin,
  Sparkles,
  ArrowRight,
  Lock,
  HardDrive,
  Database,
  Globe,
  Copy,
  Check,
  Mail,
  Image as ImageIcon,
} from 'lucide-react';

interface CompanyAdminPageProps {
  onOpenSettings?: () => void;
}

export const CompanyAdminPage: React.FC<CompanyAdminPageProps> = ({ onOpenSettings }) => {
  const brandLogoUrl = useBrandLogoUrl();
  const { isMasterAdmin, user } = useAuth();
  const [companies, setCompanies] = useState<Company[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'expired'>('all');

  // Modal State for Add / Edit
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingCompany, setEditingCompany] = useState<Company | null>(null);
  const [name, setName] = useState<string>('');
  const [slug, setSlug] = useState<string>('');
  const [companyCode, setCompanyCode] = useState<string>('');
  const [logoUrl, setLogoUrl] = useState<string>('');
  const [address, setAddress] = useState<string>('');
  const [phone, setPhone] = useState<string>('');
  const [subscriptionExpiry, setSubscriptionExpiry] = useState<string>('');
  const [adminLoginId, setAdminLoginId] = useState<string>('');
  const [adminEmail, setAdminEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [pin, setPin] = useState<string>('');

  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [copiedSlugId, setCopiedSlugId] = useState<string | null>(null);

  // Quick Reset Admin ID, Email, Password & PIN state
  const [resetModalCompany, setResetModalCompany] = useState<Company | null>(null);
  const [newAdminLoginId, setNewAdminLoginId] = useState<string>('');
  const [newAdminEmail, setNewAdminEmail] = useState<string>('');
  const [newPassword, setNewPassword] = useState<string>('');
  const [newPin, setNewPin] = useState<string>('');
  const [resetErrorMsg, setResetErrorMsg] = useState<string>('');
  const [resetSubmitting, setResetSubmitting] = useState<boolean>(false);

  // In-App Delete Confirmation Modal State
  const [deleteTargetCompany, setDeleteTargetCompany] = useState<Company | null>(null);
  const [deleteStats, setDeleteStats] = useState<Record<string, number> | null>(null);
  const [loadingDeleteStats, setLoadingDeleteStats] = useState<boolean>(false);
  const [deletingCompany, setDeletingCompany] = useState<boolean>(false);
  const [cleaningOrphans, setCleaningOrphans] = useState<boolean>(false);
  const [savingLocal, setSavingLocal] = useState<boolean>(false);

  // Developer Tabs: Companies vs Subscription Inbox
  const [activeSection, setActiveSection] = useState<'companies' | 'inbox'>('companies');
  const [demoConfig, setDemoConfig] = useState<DemoPortalConfig | null>(null);
  const [inquiries, setInquiries] = useState<SubscriptionInquiry[]>([]);
  const [unreadInquiriesCount, setUnreadInquiriesCount] = useState<number>(0);
  const [loadingDemoAdmin, setLoadingDemoAdmin] = useState<boolean>(false);

  const fetchDemoAdminData = async () => {
    setLoadingDemoAdmin(true);
    try {
      const [cfgRes, inqRes] = await Promise.all([
        api.getDemoPortalConfig(),
        api.getSubscriptionInquiries(),
      ]);
      if (cfgRes?.config) setDemoConfig(cfgRes.config);
      setInquiries(inqRes?.inquiries || []);
      setUnreadInquiriesCount(inqRes?.newCount ?? 0);
    } catch (err) {
      console.error('Failed to load demo admin data:', err);
    } finally {
      setLoadingDemoAdmin(false);
    }
  };

  const fetchCompanies = async () => {
    setLoading(true);
    try {
      const res = await api.getCompanies();
      setCompanies(res.companies);
      const validIds = new Set(res.companies.map((c) => c.id));
      if (resetModalCompany && !validIds.has(resetModalCompany.id)) {
        setResetModalCompany(null);
      }
      if (editingCompany && !validIds.has(editingCompany.id)) {
        setEditingCompany(null);
        setIsModalOpen(false);
      }
    } catch (err) {
      console.error('Failed to load companies:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCompanies();
    if (isMasterAdmin) {
      fetchDemoAdminData();
    }
  }, [isMasterAdmin]);

  const calculateDaysRemaining = (expiryDate: string): number => {
    const today = new Date(getTodayDhakaDate()).getTime();
    const expiry = new Date(expiryDate).getTime();
    const diff = Math.ceil((expiry - today) / (1000 * 60 * 60 * 24));
    return diff;
  };

  const openAddModal = () => {
    setEditingCompany(null);
    setName('');
    setSlug('');
    setCompanyCode('');
    setLogoUrl('');
    setAddress('');
    setPhone('');
    const nextYear = new Date();
    nextYear.setFullYear(nextYear.getFullYear() + 1);
    setSubscriptionExpiry(nextYear.toISOString().split('T')[0]);
    setAdminLoginId('');
    setAdminEmail('');
    setPassword('');
    setPin('');
    setErrorMsg('');
    setIsModalOpen(true);
  };

  const openEditModal = (c: Company) => {
    setEditingCompany(c);
    setName(c.name || '');
    setSlug(c.slug || '');
    setCompanyCode(c.companyCode || '');
    setLogoUrl(c.logoUrl || '');
    setAddress(c.address || '');
    setPhone(c.phone || '');
    setSubscriptionExpiry(c.subscriptionExpiry || '');
    setAdminLoginId('');
    setAdminEmail('');
    setPassword('');
    setPin('');
    setErrorMsg('');
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setSubmitting(true);

    try {
      const cleanPin = pin.trim();
      const cleanPwd = password.trim();
      if (cleanPin && (cleanPin.length < 4 || cleanPin.length > 6 || !/^\d+$/.test(cleanPin))) {
        throw new Error('ঐচ্ছিক পিন অবশ্যই ৪ থেকে ৬ ডিজিটের সংখ্যা হতে হবে।');
      }
      if (cleanPwd && cleanPwd.length < 4) {
        throw new Error('সিস্টেম এডমিনিস্ট্রেটর পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে।');
      }

      if (editingCompany) {
        await api.updateCompany(editingCompany.id, {
          name,
          slug: slug.trim() || undefined,
          companyCode: companyCode.trim().toUpperCase() || undefined,
          logoUrl,
          address,
          phone,
          subscriptionExpiry,
          adminLoginId: adminLoginId.trim() ? adminLoginId.trim() : undefined,
          adminEmail: adminEmail.trim() ? adminEmail.trim() : undefined,
          password: cleanPwd || undefined,
          pin: cleanPin || undefined,
        });
        setSuccessMsg(`কোম্পানি "${name}" এর সাবস্ক্রিপশন ও লোগো তথ্য সফলভাবে আপডেট হয়েছে!`);
      } else {
        if (!cleanPin && !cleanPwd) {
          throw new Error('নতুন কোম্পানির সিস্টেম এডমিনিস্ট্রেটরের জন্য পাসওয়ার্ড (অথবা ঐচ্ছিক পিন) দিন।');
        }
        await api.createCompany({
          name,
          slug: slug.trim() || undefined,
          companyCode: companyCode.trim().toUpperCase() || undefined,
          logoUrl,
          address,
          phone,
          subscriptionExpiry,
          adminLoginId,
          adminEmail: adminEmail.trim() || undefined,
          password: cleanPwd || undefined,
          pin: cleanPin || undefined,
        });
        setSuccessMsg(`নতুন কোম্পানি "${name}" সফলভাবে যুক্ত হয়েছে! সিস্টেম এডমিনিস্ট্রেটর নিজের আইডি ও পাসওয়ার্ড দিয়ে লগইন করতে পারবেন।`);
      }
      setIsModalOpen(false);
      await fetchCompanies();
    } catch (err: any) {
      setErrorMsg(err.message || 'কোম্পানি সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExtendSubscription = async (c: Company, daysToAdd: number) => {
    try {
      const currentExpiry = new Date(c.subscriptionExpiry > getTodayDhakaDate() ? c.subscriptionExpiry : getTodayDhakaDate());
      currentExpiry.setDate(currentExpiry.getDate() + daysToAdd);
      const newExpiry = currentExpiry.toISOString().split('T')[0];

      await api.updateCompany(c.id, {
        subscriptionExpiry: newExpiry,
        status: 'active',
      });
      setSuccessMsg(`কোম্পানি "${c.name}" এর সাবস্ক্রিপশন ${toBengaliDigits(daysToAdd)} দিন বাড়ানো হয়েছে! নতুন মেয়াদ: ${newExpiry}`);
      await fetchCompanies();
    } catch (err: any) {
      setErrorMsg(err.message || 'সাবস্ক্রিপশন বৃদ্ধি ব্যর্থ হয়েছে।');
    }
  };

  const openDeleteModal = async (c: Company) => {
    setErrorMsg('');
    setSuccessMsg('');
    setDeleteTargetCompany(c);
    setDeleteStats(null);
    setLoadingDeleteStats(true);
    try {
      const res = await api.getCompanyStats(c.id);
      setDeleteStats(res.stats || {});
    } catch {
      setDeleteStats({});
    } finally {
      setLoadingDeleteStats(false);
    }
  };

  const confirmDeleteCompany = async () => {
    if (!deleteTargetCompany) return;
    setDeletingCompany(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const targetId = deleteTargetCompany.id;
      const targetName = deleteTargetCompany.name;
      const res = await api.deleteCompany(targetId);
      if (resetModalCompany?.id === targetId) {
        setResetModalCompany(null);
      }
      if (editingCompany?.id === targetId) {
        setEditingCompany(null);
        setIsModalOpen(false);
      }
      setDeleteTargetCompany(null);
      setDeleteStats(null);
      const removedLabel = res.removedCount
        ? ` (সংশ্লিষ্ট ${toBengaliDigits(res.removedCount)} টি রেকর্ড সহ)`
        : '';
      setSuccessMsg(
        `কোম্পানি "${targetName}"${removedLabel} নিরাপদভাবে মুছে ফেলা হয়েছে। অন্য কোনো কোম্পানির ডাটাবেইজে কোনো প্রভাব পড়েনি।`
      );
      await fetchCompanies();
    } catch (err: any) {
      setErrorMsg(err.message || 'কোম্পানি মোছা যায়নি।');
    } finally {
      setDeletingCompany(false);
    }
  };

  const handleCleanupOrphans = async () => {
    setCleaningOrphans(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await api.cleanupOrphans();
      const totalCleaned = (res.serverRemoved || 0) + (res.browserRemoved || 0);
      if (totalCleaned > 0) {
        setSuccessMsg(
          `পূর্ববর্তী মুছে ফেলা কোম্পানির অবশিষ্ট ${toBengaliDigits(totalCleaned)} টি অরফান রেকর্ড ও ক্যাশ সফলভাবে পরিষ্কার করা হয়েছে।`
        );
      } else {
        setSuccessMsg('ডাটাবেইজ ও ব্রাউজার ক্যাশ সম্পূর্ণ পরিষ্কার রয়েছে — কোনো অরফান ডাটা পাওয়া যায়নি।');
      }
      await fetchCompanies();
    } catch (err: any) {
      setErrorMsg(err.message || 'অরফান ডাটা পরিষ্কার ব্যর্থ হয়েছে।');
    } finally {
      setCleaningOrphans(false);
    }
  };

  const handleSaveToLocal = async () => {
    setSavingLocal(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const stats = await api.saveToLocalStorage();
      const sizeKb = Math.max(1, Math.round((stats.localStorageBytes || 0) / 1024));
      setSuccessMsg(
        `বর্তমান ${toBengaliDigits(stats.companies)} টি কোম্পানির সকল ডাটা (${toBengaliDigits(sizeKb)} KB) ব্রাউজারের লোকাল স্টোরেজে নিরাপদভাবে সংরক্ষণ করা হয়েছে!`
      );
    } catch (err: any) {
      setErrorMsg(err.message || 'লোকাল স্টোরেজে ডাটা জমা করতে সমস্যা হয়েছে।');
    } finally {
      setSavingLocal(false);
    }
  };

  const handleCopyCompanyPortal = async (c: Company) => {
    if (!c.slug || typeof window === 'undefined') return;
    const url = `${window.location.origin}/?company=${encodeURIComponent(c.slug)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedSlugId(c.id);
      setTimeout(() => setCopiedSlugId((prev) => (prev === c.id ? null : prev)), 2000);
    } catch {}
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetModalCompany) return;
    if (!newAdminLoginId.trim() && !newAdminEmail.trim()) {
      setResetErrorMsg('সিস্টেম এডমিনিস্ট্রেটর লগইন আইডি অথবা ইমেইল দিন।');
      return;
    }
    const cleanPin = newPin.trim();
    const cleanPwd = newPassword.trim();
    if (!cleanPin && !cleanPwd) {
      setResetErrorMsg('নতুন পাসওয়ার্ড অথবা পিন দিন।');
      return;
    }
    if (cleanPin && (cleanPin.length < 4 || cleanPin.length > 6 || !/^\d+$/.test(cleanPin))) {
      setResetErrorMsg('ঐচ্ছিক পিন অবশ্যই ৪ থেকে ৬ ডিজিটের সংখ্যা হতে হবে।');
      return;
    }
    if (cleanPwd && cleanPwd.length < 4) {
      setResetErrorMsg('নতুন পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে।');
      return;
    }
    setResetSubmitting(true);
    setResetErrorMsg('');
    try {
      await api.updateCompany(resetModalCompany.id, {
        adminLoginId: newAdminLoginId.trim() || undefined,
        adminEmail: newAdminEmail.trim() || undefined,
        password: cleanPwd || undefined,
        pin: cleanPin || undefined,
      });
      setSuccessMsg(`কোম্পানি "${resetModalCompany.name}" এর সিস্টেম এডমিনিস্ট্রেটর অ্যাক্সেস সফলভাবে রিসেট হয়েছে!`);
      setResetModalCompany(null);
      await fetchCompanies();
    } catch (err: any) {
      setResetErrorMsg(err.message || 'আইডি ও পাসওয়ার্ড রিসেট ব্যর্থ হয়েছে।');
    } finally {
      setResetSubmitting(false);
    }
  };

  const [isProcessingLogo, setIsProcessingLogo] = useState<boolean>(false);

  // Handle local file upload (mobile gallery / local storage / PC drive / camera)
  const handleLogoFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setErrorMsg('শুধুমাত্র ছবি ফাইল (PNG, JPG, JPEG, WEBP) আপলোড করা যাবে।');
      return;
    }

    if (file.size > 25 * 1024 * 1024) {
      setErrorMsg('ছবির সাইজ সর্বোচ্চ ২৫ মেগাবাইট (25MB) হতে পারবে।');
      return;
    }

    setIsProcessingLogo(true);
    setErrorMsg('');

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        setIsProcessingLogo(false);
        return;
      }

      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          const MAX_DIM = 256;
          let width = img.width;
          let height = img.height;

          if (width > height) {
            if (width > MAX_DIM) {
              height = Math.round((height * MAX_DIM) / width);
              width = MAX_DIM;
            }
          } else {
            if (height > MAX_DIM) {
              width = Math.round((width * MAX_DIM) / height);
              height = MAX_DIM;
            }
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            // Optional crisp background fill for PNGs
            ctx.drawImage(img, 0, 0, width, height);
            const isPng = file.type === 'image/png';
            const compressed = canvas.toDataURL(isPng ? 'image/png' : 'image/jpeg', 0.88);
            setLogoUrl(compressed);
            setErrorMsg('');
          } else {
            setLogoUrl(reader.result as string);
          }
        } catch (err) {
          console.error('Error compressing logo:', err);
          setLogoUrl(reader.result as string);
        } finally {
          setIsProcessingLogo(false);
        }
      };

      img.onerror = () => {
        setIsProcessingLogo(false);
        setErrorMsg('ছবি প্রসেস করতে সমস্যা হয়েছে। অন্য একটি ছবি নির্বাচন করুন।');
      };

      img.src = reader.result;
    };

    reader.onerror = () => {
      setIsProcessingLogo(false);
      setErrorMsg('ফাইলটি পড়তে সমস্যা হয়েছে। আবার চেষ্টা করুন।');
    };

    reader.readAsDataURL(file);
    // Reset file input value so selecting the same file again triggers onChange
    e.target.value = '';
  };

  const today = getTodayDhakaDate();

  const filteredCompanies = companies.filter((c) => {
    const isExpired = c.subscriptionExpiry < today || c.status === 'expired';
    if (statusFilter === 'active' && isExpired) return false;
    if (statusFilter === 'expired' && !isExpired) return false;
    if (!searchTerm.trim()) return true;
    const term = searchTerm.toLowerCase();
    return (
      c.name.toLowerCase().includes(term) ||
      (c.phone && c.phone.includes(term)) ||
      (c.address && c.address.toLowerCase().includes(term))
    );
  });

  const activeCount = companies.filter((c) => c.subscriptionExpiry >= today && c.status === 'active').length;
  const expiredCount = companies.length - activeCount;

  return (
    <div className="space-y-3">
      {/* Compact Header Card */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="bg-[#1d4ed8] px-3 py-2 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[10px] text-[#dbeafe] font-bold">
              <span className="px-1.5 py-0.2 rounded bg-white/15 border border-white/25 text-white">সিস্টেম ডেভেলপার</span>
              <span>·</span>
              <span className="truncate">{user?.name || 'Zayem Bhuiya'}</span>
            </div>
            <h2 className="text-xs sm:text-sm font-bold flex items-center gap-1.5 mt-0.5 truncate text-white">
              <Building2 className="w-4 h-4 shrink-0 text-[#bfdbfe]" />
              <span className="truncate">কোম্পানি ও সাবস্ক্রিপশন ব্যবস্থাপনা</span>
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={fetchCompanies}
              className="p-1.5 bg-white/15 hover:bg-white/25 border border-white/25 text-white rounded-lg transition-colors cursor-pointer"
              title="রিফ্রেশ"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>

            {isMasterAdmin && (
              <>
                {onOpenSettings && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          sessionStorage.setItem('toms_focus_system_brand', '1');
                        } catch {}
                        onOpenSettings();
                        setTimeout(() => window.dispatchEvent(new CustomEvent('toms-focus-system-brand')), 120);
                      }}
                      className="px-2.5 py-1 bg-white/15 hover:bg-white/25 border border-white/25 text-white rounded-lg text-[11px] font-bold flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
                      title="মূল সিস্টেম লোগো ও অ্যাপ আইকন পরিবর্তন করুন"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      <span>মূল সিস্টেম লোগো</span>
                    </button>

                    <button
                      type="button"
                      onClick={onOpenSettings}
                      className="px-2.5 py-1 bg-white/15 hover:bg-white/25 border border-white/25 text-white rounded-lg text-[11px] font-bold flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
                      title="ডেভেলপার ইমেইল ও পাসওয়ার্ড পরিবর্তন করুন"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>আমার ইমেইল ও পাসওয়ার্ড</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={handleCleanupOrphans}
                  disabled={cleaningOrphans}
                  className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 border border-amber-500 text-white rounded-lg text-[11px] font-bold flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                  title="পুরানো অরফান ডাটা পরিষ্কার করুন"
                >
                  <Database className={`w-3.5 h-3.5 ${cleaningOrphans ? 'animate-pulse' : ''}`} />
                  <span>{cleaningOrphans ? 'পরিষ্কার হচ্ছে...' : 'পুরানো ডাটা পরিষ্কার'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleSaveToLocal}
                  disabled={savingLocal}
                  className="px-2.5 py-1 bg-teal-600 hover:bg-teal-700 text-white border border-teal-500 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                  title="ব্রাউজার লোকাল স্টোরেজে জমা করুন"
                >
                  <HardDrive className="w-3.5 h-3.5" />
                  <span>{savingLocal ? 'সংরক্ষণ হচ্ছে...' : 'লোকাল সেভ'}</span>
                </button>

                <button
                  type="button"
                  onClick={openAddModal}
                  className="px-2.5 py-1 bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-lg text-[11px] font-extrabold flex items-center gap-1 shadow-2xs transition-all whitespace-nowrap cursor-pointer border border-[#1e40af]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>নতুন কোম্পানি</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Messages */}
      {successMsg && (
        <div className="p-2.5 bg-[#eff6ff] text-[#1e3a8a] rounded-xl text-xs font-semibold border border-[#bfdbfe] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4 shrink-0 text-[#1d4ed8]" />
            <span>{successMsg}</span>
          </div>
          <button type="button" onClick={() => setSuccessMsg('')} className="text-slate-500 hover:text-[#1e3a8a]">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="p-2.5 bg-red-50 text-red-700 rounded-xl text-xs font-semibold border border-red-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
            <span>{errorMsg}</span>
          </div>
          <button type="button" onClick={() => setErrorMsg('')} className="text-red-500 hover:text-red-800">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Developer Section Switcher */}
      {isMasterAdmin && (
        <div className="vms-tab-group p-1.5 rounded-xl grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setActiveSection('companies')}
            className={`px-3 py-2 min-h-[42px] rounded-lg text-[11px] sm:text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              activeSection === 'companies' ? 'vms-tab-selected' : 'vms-tab-idle'
            }`}
          >
            <Building2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">কোম্পানি তালিকা ({toBengaliDigits(companies.length)})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSection('inbox')}
            className={`px-3 py-2 min-h-[42px] rounded-lg text-[11px] sm:text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              activeSection === 'inbox' ? 'vms-tab-selected' : 'vms-tab-idle'
            }`}
          >
            <Inbox className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">সাবস্ক্রিপশন ইনবক্স</span>
            {unreadInquiriesCount > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-black tabular-nums ${
                  activeSection === 'inbox'
                    ? 'bg-rose-600 text-white'
                    : 'bg-rose-600 text-white'
                }`}
              >
                {toBengaliDigits(unreadInquiriesCount)}
              </span>
            )}
          </button>
        </div>
      )}

      {isMasterAdmin && activeSection !== 'companies' ? (
        <DeveloperDemoPortalManager
          mode={activeSection}
          config={demoConfig}
          inquiries={inquiries}
          loadingData={loadingDemoAdmin}
          onConfigUpdated={(nextCfg) => setDemoConfig(nextCfg)}
          onRefreshAll={async () => {
            await Promise.all([fetchDemoAdminData(), fetchCompanies()]);
          }}
          onNotifySuccess={(msg) => {
            setErrorMsg('');
            setSuccessMsg(msg);
          }}
          onNotifyError={(msg) => {
            setSuccessMsg('');
            setErrorMsg(msg);
          }}
        />
      ) : (
      <>
      {/* Excel-Sheet 3-Column KPI Matrix */}
      <div className="bg-slate-200 border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="grid grid-cols-3 gap-px">
          <div className="bg-white flex flex-col">
            <div className="bg-[#1d4ed8] px-2.5 py-1 flex items-center justify-between gap-1 text-white">
              <span className="text-[10px] font-bold truncate">মোট কোম্পানি</span>
              <Building2 className="w-3 h-3 shrink-0 opacity-90 text-[#bfdbfe]" />
            </div>
            <div className="px-2.5 py-1.5 flex items-baseline justify-between gap-1">
              <span className="text-sm sm:text-base font-black text-slate-900 tabular-nums">
                {toBengaliDigits(companies.length)}
              </span>
              <span className="text-[10px] text-slate-500 hidden sm:inline">টি প্রতিষ্ঠান</span>
            </div>
          </div>

          <div className="bg-white flex flex-col">
            <div className="bg-[#1e40af] px-2.5 py-1 flex items-center justify-between gap-1 text-white">
              <span className="text-[10px] font-bold truncate">সক্রিয় সাবস্ক্রিপশন</span>
              <ShieldCheck className="w-3 h-3 shrink-0 opacity-90 text-[#bfdbfe]" />
            </div>
            <div className="px-2.5 py-1.5 flex items-baseline justify-between gap-1">
              <span className="text-sm sm:text-base font-black text-[#1d4ed8] tabular-nums">
                {toBengaliDigits(activeCount)}
              </span>
              <span className="text-[10px] text-slate-500 hidden sm:inline">সচল</span>
            </div>
          </div>

          <div className="bg-white flex flex-col">
            <div className="bg-[#1e3a8a] px-2.5 py-1 flex items-center justify-between gap-1 text-white">
              <span className="text-[10px] font-bold truncate">মেয়াদোত্তীর্ণ</span>
              <AlertTriangle className="w-3 h-3 shrink-0 opacity-90 text-[#bfdbfe]" />
            </div>
            <div className="px-2.5 py-1.5 flex items-baseline justify-between gap-1">
              <span className="text-sm sm:text-base font-black tabular-nums text-[#1e3a8a]">
                {toBengaliDigits(expiredCount)}
              </span>
              <span className="text-[10px] text-slate-500 hidden sm:inline">নবায়ন প্রয়োজন</span>
            </div>
          </div>
        </div>
      </div>

      {/* Compact Filter and Search Bar */}
      <div className="bg-white p-2.5 rounded-xl border border-slate-200 shadow-2xs flex flex-col sm:flex-row items-center justify-between gap-2">
        <div className="relative w-full sm:w-80">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm ?? ''}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="কোম্পানির নাম বা মোবাইল নম্বর দিয়ে খুঁজুন..."
            className="w-full pl-8 pr-2.5 py-1.5 bg-[#f8fafc] border border-slate-200 rounded-lg text-xs text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
          />
        </div>

        <div className="flex items-center gap-1 vms-tab-group p-0.5 rounded-lg w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer flex-1 sm:flex-none ${
              statusFilter === 'all' ? 'vms-tab-selected' : 'vms-tab-idle'
            }`}
          >
            সব ({toBengaliDigits(companies.length)})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('active')}
            className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer flex-1 sm:flex-none ${
              statusFilter === 'active' ? 'vms-tab-selected' : 'vms-tab-idle'
            }`}
          >
            সক্রিয় ({toBengaliDigits(activeCount)})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('expired')}
            className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer flex-1 sm:flex-none ${
              statusFilter === 'expired' ? 'vms-tab-selected' : 'vms-tab-idle'
            }`}
          >
            মেয়াদোত্তীর্ণ ({toBengaliDigits(expiredCount)})
          </button>
        </div>
      </div>

      {/* Company Sheet Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {filteredCompanies.map((c) => {
          const daysLeft = calculateDaysRemaining(c.subscriptionExpiry);
          const isExpired = daysLeft <= 0;

          return (
            <div
              key={c.id}
              className={`bg-white rounded-xl border transition-all shadow-2xs overflow-hidden flex flex-col justify-between ${
                isExpired ? 'border-[#1e3a8a] ring-1 ring-[#1e3a8a]/20' : 'border-slate-200'
              }`}
            >
              <div>
                {/* Card Top Strip */}
                <div className={`${isExpired ? 'bg-[#1e3a8a]' : 'bg-[#1d4ed8]'} px-3 py-1.5 text-white flex items-center justify-between gap-2`}>
                  <div className="flex items-center gap-2 min-w-0">
                    <img
                      src={c.logoUrl || brandLogoUrl}
                      alt={c.name}
                      className="w-7 h-7 rounded-lg object-cover border border-white/50 bg-[#1e3a8a] shrink-0"
                    />
                    <div className="min-w-0">
                      <h3 className="font-bold text-xs truncate">{c.name}</h3>
                      <div className="text-[10px] text-[#dbeafe] flex items-center gap-1">
                        <Lock className="w-2.5 h-2.5" />
                        <span>সিস্টেম এডমিন আইডি গোপন</span>
                      </div>
                    </div>
                  </div>

                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/15 border border-white/25 text-[10px] font-bold shrink-0">
                    {isExpired ? <AlertTriangle className="w-3 h-3 text-[#bfdbfe]" /> : <CheckCircle className="w-3 h-3 text-[#bfdbfe]" />}
                    <span>{isExpired ? 'মেয়াদোত্তীর্ণ' : 'সক্রিয়'}</span>
                  </span>
                </div>

                {/* Sheet Body */}
                <div className="divide-y divide-slate-200 dark:divide-[#1e3358] text-[11px]">
                  <div className="px-3 py-1.5 bg-white dark:bg-[#0e1b33] flex items-center justify-between gap-2 text-slate-700 dark:text-slate-200">
                    <span className="flex items-center gap-1.5 truncate">
                      <MapPin className="w-3 h-3 text-[#1d4ed8] dark:text-[#5ceeff] shrink-0" />
                      <span className="truncate">{c.address || 'ঠিকানা নির্ধারিত হয়নি'}</span>
                    </span>
                    <span className="flex items-center gap-1 font-mono shrink-0 text-slate-800 dark:text-[#ccf8ff] font-semibold">
                      <Phone className="w-3 h-3 text-[#1d4ed8] dark:text-[#5ceeff]" />
                      <span>{c.phone || '-'}</span>
                    </span>
                  </div>

                  <div className="px-3 py-1.5 bg-[#f1f5f9] dark:bg-[#091428] flex items-center justify-between gap-2">
                    <span className="text-slate-600 dark:text-slate-300 flex items-center gap-1 font-medium">
                      <Calendar className="w-3 h-3 text-[#1d4ed8] dark:text-[#5ceeff]" />
                      <span>মেয়াদ: {formatBengaliDate(c.subscriptionExpiry)}</span>
                    </span>
                    {isExpired ? (
                      <span className="font-bold text-red-600 dark:text-[#ff4d6d]">
                        শেষ ({toBengaliDigits(Math.abs(daysLeft))} দিন আগে)
                      </span>
                    ) : (
                      <span className={`font-bold ${daysLeft <= 15 ? 'text-[#dc2626] dark:text-[#ffb020]' : 'text-[#15803d] dark:text-[#22ff66]'}`}>
                        {toBengaliDigits(daysLeft)} দিন বাকি
                      </span>
                    )}
                  </div>

                  {(c.slug || c.companyCode) && (
                    <div className="px-3 py-1.5 bg-white dark:bg-[#0e1b33] flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 min-w-0 text-slate-700 dark:text-slate-200 font-mono text-[10.5px] truncate">
                        <Globe className="w-3 h-3 text-[#1d4ed8] dark:text-[#5ceeff] shrink-0" />
                        <span className="truncate">/?company={c.slug}</span>
                        {c.companyCode && (
                          <span className="px-1.5 py-0.2 rounded bg-[#eff6ff] dark:bg-[#172b52] border border-[#bfdbfe] dark:border-[#00e5ff]/40 text-[#1e3a8a] dark:text-[#5ceeff] font-bold shrink-0">
                            {c.companyCode}
                          </span>
                        )}
                      </span>
                      {c.slug && (
                        <button
                          type="button"
                          onClick={() => handleCopyCompanyPortal(c)}
                          className="px-2 py-0.5 bg-[#eff6ff] dark:bg-[#1d345e] hover:bg-[#dbeafe] dark:hover:bg-[#254378] text-[#1d4ed8] dark:text-[#5ceeff] border border-[#bfdbfe] dark:border-[#3b66ab] rounded text-[10px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                          title="কোম্পানির নিজস্ব লগইন লিংক কপি করুন"
                        >
                          {copiedSlugId === c.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedSlugId === c.id ? 'কপি' : 'লিংক'}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="p-2.5 bg-[#f8fafc] dark:bg-[#0b162c] border-t border-slate-200 dark:border-[#1e3358] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleExtendSubscription(c, 30)}
                      className="px-2 py-1 bg-[#eff6ff] dark:bg-[#1d345e] hover:bg-[#dbeafe] dark:hover:bg-[#254378] text-[#1d4ed8] dark:text-[#ccf8ff] border border-[#bfdbfe] dark:border-[#3b66ab] rounded-md text-[10.5px] font-bold transition-colors cursor-pointer"
                      title="সাবস্ক্রিপশন ৩০ দিন বাড়ান"
                    >
                      +৩০ দিন
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExtendSubscription(c, 90)}
                      className="px-2 py-1 bg-[#eff6ff] dark:bg-[#1d345e] hover:bg-[#dbeafe] dark:hover:bg-[#254378] text-[#1d4ed8] dark:text-[#ccf8ff] border border-[#bfdbfe] dark:border-[#3b66ab] rounded-md text-[10.5px] font-bold transition-colors cursor-pointer"
                      title="সাবস্ক্রিপশন ৩ মাস বাড়ান"
                    >
                      +৩ মাস
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExtendSubscription(c, 365)}
                      className="px-2 py-1 bg-[#1e3a8a] dark:bg-[#1d4ed8] hover:bg-[#1e40af] dark:hover:bg-[#2563eb] text-white border border-[#1e40af] dark:border-[#5ceeff]/45 rounded-md text-[10.5px] font-bold transition-colors cursor-pointer"
                      title="সাবস্ক্রিপশন ১ বছর বাড়ান"
                    >
                      +১ বছর
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setResetModalCompany(c);
                        setNewAdminLoginId('');
                        setNewAdminEmail('');
                        setNewPassword('');
                        setNewPin('');
                        setResetErrorMsg('');
                      }}
                      className="p-1 text-[#1d4ed8] dark:text-[#5ceeff] hover:bg-[#eff6ff] dark:hover:bg-[#1d345e] rounded transition-colors cursor-pointer"
                      title="সিস্টেম এডমিনিস্ট্রেটর আইডি, ইমেইল ও পাসওয়ার্ড/পিন রিসেট করুন"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(c)}
                      className="p-1 text-[#1d4ed8] dark:text-[#22ff66] hover:bg-[#eff6ff] dark:hover:bg-[#1d345e] rounded transition-colors cursor-pointer"
                      title="সম্পাদনা করুন"
                    >
                      <Edit className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openDeleteModal(c)}
                      className="p-1 text-red-600 dark:text-[#ff4d6d] hover:bg-red-50 dark:hover:bg-rose-950/40 rounded transition-colors cursor-pointer"
                      title="কোম্পানি ও এর সব ডাটা নিরাপদভাবে মুছুন"
                      aria-label={`${c.name} মুছুন`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Data Isolation Notice instead of Company Dashboard Entry */}
                <div className="w-full px-3 py-1.5 bg-[#eff6ff] dark:bg-[#112242] border border-[#bfdbfe] dark:border-[#24447c] text-[#1e3a8a] dark:text-[#ccf8ff] rounded-lg text-[10.5px] font-bold flex items-center justify-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#15803d] dark:text-[#22ff66] shrink-0" />
                  <span>অভ্যন্তরীণ ডাটা সুরক্ষিত — শুধুমাত্র কোম্পানির ম্যানেজার প্রবেশাধিকার</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {filteredCompanies.length === 0 && !loading && (
        <div className="bg-white p-12 text-center rounded-3xl border border-dashed border-slate-300">
          <Building2 className="w-12 h-12 text-[#93c5fd] mx-auto mb-3" />
          <div className="text-sm font-bold text-slate-700">কোনো কোম্পানি খুঁজে পাওয়া যায়নি</div>
          <p className="text-xs text-slate-400 mt-1">
            নতুন পরিবহন কোম্পানি ও সাবস্ক্রিপশন তৈরি করতে উপরের বোতামে ক্লিক করুন।
          </p>
        </div>
      )}
      </>
      )}

      {/* Add / Edit Company Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 max-h-[92dvh] sm:max-h-[88dvh] flex flex-col overflow-hidden">
            <div className="shrink-0 px-4 py-3 bg-[#1d4ed8] text-white flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-white truncate">
                  {editingCompany ? 'কোম্পানি তথ্য ও সাবস্ক্রিপশন সম্পাদনা' : 'নতুন কোম্পানি ও সাবস্ক্রিপশন তৈরি'}
                </h3>
                <p className="text-[11px] text-[#dbeafe] truncate">
                  কোম্পানির নাম, লোগো, সিস্টেম এডমিনের প্রাথমিক আইডি/পাসওয়ার্ড ও মেয়াদ দিন
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 text-[#dbeafe] hover:text-white hover:bg-white/15 rounded-lg cursor-pointer shrink-0"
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
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    কোম্পানির নাম (Company Name) *
                  </label>
                  <input
                    type="text"
                    value={name ?? ''}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="যেমন: ঢাকা এক্সপ্রেস, সোনার বাংলা ট্রাভেলস"
                    className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-semibold outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5">
                    কোম্পানির নিজস্ব লোগো (গ্যালারি / ড্রাইভ / লোকাল স্টোরেজ থেকে আপলোড)
                  </label>
                  <div className="flex items-center gap-3 p-3 bg-[#f8fafc] border border-slate-200 rounded-2xl">
                    {logoUrl ? (
                      <div className="relative group shrink-0">
                        <img
                          src={logoUrl}
                          alt="Company Logo"
                          className="w-14 h-14 rounded-xl object-cover border-2 border-[#1d4ed8] shadow-sm bg-white"
                        />
                        <button
                          type="button"
                          onClick={() => setLogoUrl('')}
                          className="absolute -top-1.5 -right-1.5 bg-[#1e3a8a] text-white rounded-full p-1 shadow-md hover:bg-[#1e40af] cursor-pointer"
                          title="লোগো মুছে ফেলুন"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ) : (
                      <div className="w-14 h-14 rounded-xl border-2 border-dashed border-slate-300 flex items-center justify-center text-[#1d4ed8] bg-white shrink-0">
                        <Building2 className="w-6 h-6" />
                      </div>
                    )}

                    <div className="flex-1 min-w-0">
                      <label
                        htmlFor="company-logo-file-input"
                        className={`inline-flex items-center gap-2 px-3 py-1.5 ${
                          isProcessingLogo ? 'bg-[#1e3a8a]' : 'bg-[#1d4ed8] hover:bg-[#1e40af]'
                        } text-white rounded-xl text-xs font-bold cursor-pointer transition-colors shadow-xs`}
                      >
                        {isProcessingLogo ? (
                          <>
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <span>লোগো প্রসেস হচ্ছে...</span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>{logoUrl ? 'নতুন ছবি আপলোড করুন' : 'ডিভাইস বা ড্রাইভ থেকে লোগো নির্বাচন'}</span>
                          </>
                        )}
                      </label>
                      <input
                        id="company-logo-file-input"
                        type="file"
                        accept="image/*"
                        onChange={handleLogoFileUpload}
                        className="hidden"
                      />
                      <div className="text-[10px] text-slate-600 mt-1">
                        মোবাইল বা পিসির গ্যালারি/ড্রাইভ থেকে যে কোনো ছবি/লোগো সিলেক্ট করুন (PNG, JPG, WEBP)
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      পোর্টাল স্লাগ (ঐচ্ছিক)
                    </label>
                    <input
                      type="text"
                      value={slug ?? ''}
                      onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                      placeholder="যেমন: chandra-paribahan"
                      className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-mono font-bold outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      কোম্পানি কোড (ঐচ্ছিক)
                    </label>
                    <input
                      type="text"
                      value={companyCode ?? ''}
                      onChange={(e) => setCompanyCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))}
                      placeholder="যেমন: CHANDRA01"
                      className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-mono font-bold uppercase outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      সিস্টেম এডমিন লগইন আইডি {editingCompany ? '(রিসেট করতে চাইলে)' : '*'}
                    </label>
                    <input
                      type="text"
                      value={adminLoginId ?? ''}
                      onChange={(e) => setAdminLoginId(e.target.value)}
                      placeholder={editingCompany ? 'অপরিবর্তিত রাখতে খালি রাখুন' : 'যেমন: manager1, transport01'}
                      className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-mono font-bold outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                      required={!editingCompany}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1 flex items-center gap-1">
                      <Mail className="w-3.5 h-3.5 text-[#1d4ed8]" />
                      <span>সিস্টেম এডমিন ইমেইল (ঐচ্ছিক)</span>
                    </label>
                    <input
                      type="email"
                      value={adminEmail ?? ''}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      placeholder="যেমন: manager1@company.com"
                      className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-mono outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      সিস্টেম এডমিন পাসওয়ার্ড (৪+ অক্ষর, ইচ্ছেমতো) {editingCompany ? '(বদলাতে চাইলে)' : '*'}
                    </label>
                    <input
                      type="password"
                      value={password ?? ''}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={editingCompany ? 'বদল না করলে খালি' : 'যেমন: Pass@123'}
                      className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-mono outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      ঐচ্ছিক পিন (৪-৬ ডিজিট)
                    </label>
                    <input
                      type="password"
                      maxLength={6}
                      value={pin ?? ''}
                      onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder={editingCompany ? 'পরিবর্তন না করলে খালি রাখুন' : 'ঐচ্ছিক (পাসওয়ার্ড ছাড়া পিন চাইলে)'}
                      className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-mono outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    সাবস্ক্রিপশনের মেয়াদ শেষ হওয়ার তারিখ *
                  </label>
                  <DateInput
                    value={subscriptionExpiry ?? ''}
                    onChange={(e) => setSubscriptionExpiry(e.target.value)}
                    className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-bold outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                    required
                  />
                  <div className="flex flex-wrap items-center gap-2 mt-2">
                    <span className="text-[10px] text-slate-500">দ্রুত মেয়াদ সেট:</span>
                    {[
                      { label: '+১ মাস', days: 30 },
                      { label: '+৩ মাস', days: 90 },
                      { label: '+৬ মাস', days: 180 },
                      { label: '+১ বছর', days: 365 },
                    ].map((p, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => {
                          const d = new Date();
                          d.setDate(d.getDate() + p.days);
                          setSubscriptionExpiry(d.toISOString().split('T')[0]);
                        }}
                        className="text-[10px] px-2 py-0.5 rounded bg-[#eff6ff] hover:bg-[#dbeafe] border border-[#bfdbfe] text-[#1e3a8a] font-semibold cursor-pointer"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      প্রধান অফিসের ঠিকানা
                    </label>
                    <input
                      type="text"
                      value={address ?? ''}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="টার্মিনাল বা প্রধান অফিস"
                      className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      হটলাইন / মোবাইল নম্বর
                    </label>
                    <input
                      type="text"
                      value={phone ?? ''}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="01711-XXXXXX"
                      className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                    />
                  </div>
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
                  disabled={submitting}
                  className="flex-1 sm:flex-none px-5 py-2.5 min-h-[44px] bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-xl text-xs font-bold shadow-md flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle className="w-4 h-4" />
                  <span>{editingCompany ? 'আপডেট সংরক্ষণ' : 'কোম্পানি তৈরি করুন'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quick Reset Admin ID & PIN Modal */}
      {resetModalCompany && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92dvh] sm:max-h-[88dvh]">
            <div className="shrink-0 px-4 py-3 bg-[#1d4ed8] text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-white/15 border border-white/25 text-[#bfdbfe] flex items-center justify-center font-bold shrink-0">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-sm text-white truncate">সিস্টেম এডমিন লগইন আইডি ও পাসওয়ার্ড রিসেট</h3>
                  <div className="text-[11px] text-[#dbeafe] truncate">{resetModalCompany.name}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setResetModalCompany(null)}
                className="p-1.5 text-[#dbeafe] hover:text-white rounded-lg hover:bg-white/15 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleResetSubmit} className="flex-1 flex flex-col min-h-0 overflow-hidden">
              <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-3.5 text-slate-900">
                {resetErrorMsg && (
                  <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs font-semibold rounded-xl flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
                    <span>{resetErrorMsg}</span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    সিস্টেম এডমিন লগইন আইডি
                  </label>
                  <input
                    type="text"
                    value={newAdminLoginId}
                    onChange={(e) => setNewAdminLoginId(e.target.value)}
                    placeholder="যেমন: manager01"
                    className="w-full px-3.5 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-mono font-bold outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    সিস্টেম এডমিন ইমেইল (ঐচ্ছিক)
                  </label>
                  <input
                    type="email"
                    value={newAdminEmail}
                    onChange={(e) => setNewAdminEmail(e.target.value)}
                    placeholder="যেমন: manager1@company.com"
                    className="w-full px-3.5 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-mono font-bold outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      নতুন পাসওয়ার্ড (৪+ অক্ষর, ইচ্ছেমতো)
                    </label>
                    <input
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="পাসওয়ার্ড সেট করুন"
                      className="w-full px-3.5 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-mono font-bold outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      ঐচ্ছিক পিন (৪-৬ ডিজিট)
                    </label>
                    <input
                      type="password"
                      maxLength={6}
                      value={newPin}
                      onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="ঐচ্ছিক (খালি রাখতে পারেন)"
                      className="w-full px-3.5 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-mono font-bold outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                    />
                  </div>
                </div>

                <div className="text-[10px] text-slate-600">
                  এই নতুন আইডি/ইমেইল এবং পাসওয়ার্ড (অথবা ঐচ্ছিক পিন) দিয়ে সিস্টেম এডমিনিস্ট্রেটর লগইন করতে পারবেন এবং পরে ভেতর থেকে নিজেই পরিবর্তন করে নিতে পারবেন।
                </div>
              </div>

              <div className="shrink-0 px-4 py-3 bg-[#eff6ff] border-t border-[#bfdbfe] flex items-center justify-end gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  onClick={() => setResetModalCompany(null)}
                  className="px-4 py-2.5 min-h-[44px] bg-white hover:bg-[#f8fafc] border border-slate-200 text-[#1e3a8a] rounded-xl text-xs font-bold cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={resetSubmitting}
                  className="flex-1 sm:flex-none px-5 py-2.5 min-h-[44px] bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-xl text-xs font-bold shadow-md flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>{resetSubmitting ? 'সংরক্ষণ হচ্ছে...' : 'অ্যাক্সেস আপডেট করুন'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Safe Isolated Delete Confirmation Modal */}
      {deleteTargetCompany && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-company-title"
        >
          <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col max-h-[92dvh] sm:max-h-[88dvh] overflow-hidden">
            <div className="shrink-0 px-4 py-3 bg-[#1d4ed8] text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-4 h-4 text-[#bfdbfe]" />
                </div>
                <div className="min-w-0">
                  <h3 id="delete-company-title" className="font-bold text-sm truncate">
                    কোম্পানি স্থায়ীভাবে মুছে ফেলার নিশ্চিতকরণ
                  </h3>
                  <div className="text-[11px] text-[#dbeafe] truncate">{deleteTargetCompany.name}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !deletingCompany && setDeleteTargetCompany(null)}
                disabled={deletingCompany}
                className="p-1.5 text-[#dbeafe] hover:text-white rounded-lg hover:bg-white/15 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-3.5">
              <div className="text-xs text-slate-800 leading-relaxed">
                আপনি কি নিশ্চিতভাবে <strong className="text-slate-900">"{deleteTargetCompany.name}"</strong> কোম্পানি ও এর অধীনস্থ সকল রেকর্ড মুছে ফেলতে চান?
              </div>

              <div className="bg-[#f8fafc] rounded-xl border border-slate-200 p-3">
                <div className="text-[11px] font-bold text-slate-600 mb-2">
                  এই কোম্পানির সাথে যেসব নিজস্ব ডাটা মুছে যাবে:
                </div>
                {loadingDeleteStats ? (
                  <div className="py-4 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#1d4ed8]" />
                    <span>ডাটাবেইজ রেকর্ড হিসাব করা হচ্ছে...</span>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    {[
                      { label: 'ইউজার ও অপারেটর', val: deleteStats?.users || 0 },
                      { label: 'কাউন্টার', val: deleteStats?.counters || 0 },
                      { label: 'গাড়ি', val: deleteStats?.vehicles || 0 },
                      { label: 'রুট', val: deleteStats?.routes || 0 },
                      { label: 'ট্রিপ / শিডিউল', val: deleteStats?.schedules || 0 },
                      { label: 'টিকিট বুকিং', val: deleteStats?.bookings || 0 },
                      { label: 'ট্রিপ হিসাব সমন্বয়', val: deleteStats?.reconciliations || 0 },
                      { label: 'ফুয়েল লগ এন্ট্রি', val: deleteStats?.fuelEntries || 0 },
                    ].map((row) => (
                      <div
                        key={row.label}
                        className="flex items-center justify-between px-2.5 py-1.5 bg-white rounded-lg border border-slate-200"
                      >
                        <span className="text-slate-600">{row.label}</span>
                        <span className="font-bold text-slate-900 tabular-nums">
                          {toBengaliDigits(row.val)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-3 bg-[#eff6ff] border border-[#bfdbfe] rounded-xl text-[11px] text-[#1e3a8a] font-medium leading-relaxed">
                সুরক্ষা নিশ্চিত: কেবল এই কোম্পানির (<span className="font-mono">{deleteTargetCompany.id}</span>) নিজস্ব ডাটা ও ব্রাউজার ক্যাশ মুছে যাবে। অন্য কোনো কোম্পানির ডাটাবেইজ, টিকিট বা সিস্টেম ডেভেলপার অ্যাকাউন্টে কোনো প্রভাব পড়বে না।
              </div>
            </div>

            <div className="shrink-0 px-4 py-3 bg-[#eff6ff] border-t border-[#bfdbfe] flex items-center justify-end gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <button
                type="button"
                onClick={() => setDeleteTargetCompany(null)}
                disabled={deletingCompany}
                className="px-4 py-2.5 min-h-[44px] bg-white hover:bg-[#f8fafc] border border-slate-200 text-[#1e3a8a] rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                বাতিল করুন
              </button>
              <button
                type="button"
                onClick={confirmDeleteCompany}
                disabled={deletingCompany || loadingDeleteStats}
                className="flex-1 sm:flex-none px-4 py-2.5 min-h-[44px] bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold shadow-sm flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deletingCompany ? 'মুছে ফেলা হচ্ছে...' : 'কোম্পানি ও সব ডাটা মুছুন'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
