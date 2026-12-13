import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
import { api } from '../services/api.ts';
import { browserDb } from '../services/browserDb.ts';
import { useDataSync } from '../hooks/useDataSync.ts';
import { toBengaliDigits, formatBengaliDate, formatBengaliDateTime } from '../utils/formatters.ts';
import type { SystemSettings } from '../types/index.ts';
import {
  Settings,
  Bell,
  Save,
  CheckCircle,
  AlertCircle,
  HardDrive,
  Download,
  Upload,
  Database,
  RefreshCw,
  AlertTriangle,
  X,
  KeyRound,
  Lock,
  Image as ImageIcon,
  RotateCcw,
  Smartphone,
  Eye,
  EyeOff,
  Mail,
  Globe,
  Copy,
  Check,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { PurgeTripsModal } from '../components/PurgeTripsModal.tsx';
import {
  useBrandLogoUrl,
  getCurrentBrandVersion,
  applyBrandVersionToDocument,
  syncBrandAssetsFromServer,
  getCompanyIconUrl,
  setCompanyPortalBrand,
} from '../utils/brandAssets.ts';

type LocalBackupStats = Awaited<ReturnType<typeof browserDb.getLocalStorageStats>>;

export const SettingsPage: React.FC = () => {
  const { user, isSystemDeveloper, isSystemAdmin, canAccessSettings, activeCompanyId, refreshUser, updateOwnCredentials } = useAuth();
  const [settings, setSettings] = useState<SystemSettings>({
    companyName: 'Transport Organization Management System',
    subTitle: 'কাউন্টার বুকিং ও ট্রিপ ইনফরমেশন',
    hotline: '01711-000000',
    defaultFare: 550,
    noticeText: '',
    currency: '৳',
    timezone: 'Asia/Dhaka',
  });
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [successMsg, setSuccessMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  // Local Storage & Backup State
  const [localStats, setLocalStats] = useState<LocalBackupStats | null>(null);
  const [savingLocal, setSavingLocal] = useState<boolean>(false);
  const [exportingJson, setExportingJson] = useState<boolean>(false);
  const [cleaningOrphans, setCleaningOrphans] = useState<boolean>(false);
  const [pendingRestoreVault, setPendingRestoreVault] = useState<{
    fileName: string;
    vault: any;
    companiesCount: number;
    recordsCount: number;
  } | null>(null);
  const [restoringBackup, setRestoringBackup] = useState<boolean>(false);
  const [showPurgeTripsModal, setShowPurgeTripsModal] = useState<boolean>(false);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  // Own Credentials (Email, Login ID, Password & Optional PIN) Update State
  const canSetEmail =
    user?.role === 'system_developer' ||
    user?.role === 'super_admin' ||
    user?.role === 'manager_1' ||
    user?.role === 'master_admin' ||
    user?.role === 'company_admin';

  const [credCurrentSecret, setCredCurrentSecret] = useState<string>('');
  const [showCurrentSecret, setShowCurrentSecret] = useState<boolean>(false);
  const [credNewEmail, setCredNewEmail] = useState<string>(user?.email || '');
  const [credNewLoginId, setCredNewLoginId] = useState<string>(user?.loginId || '');
  const [credNewPassword, setCredNewPassword] = useState<string>('');
  const [credConfirmPassword, setCredConfirmPassword] = useState<string>('');
  const [showNewPassword, setShowNewPassword] = useState<boolean>(false);
  const [credNewPin, setCredNewPin] = useState<string>('');
  const [credConfirmPin, setCredConfirmPin] = useState<string>('');
  const [credDisablePin, setCredDisablePin] = useState<boolean>(false);
  const [updatingCreds, setUpdatingCreds] = useState<boolean>(false);
  const [credError, setCredError] = useState<string>('');
  const [credSuccess, setCredSuccess] = useState<string>('');

  // Company Custom Login Portal & Security Policy State
  const targetCompanyId = user?.company?.id || user?.companyId || activeCompanyId;
  const [portalSlug, setPortalSlug] = useState<string>(user?.company?.slug || '');
  const [portalCode, setPortalCode] = useState<string>(user?.company?.companyCode || '');
  const [portalAuthMode, setPortalAuthMode] = useState<'pin_only' | 'password_only' | 'both'>(
    user?.company?.loginConfig?.authMode || 'both'
  );
  const [requireCodeOnGlobal, setRequireCodeOnGlobal] = useState<boolean>(
    Boolean(user?.company?.loginConfig?.requireCompanyCodeOnGlobal)
  );
  const [portalHeadline, setPortalHeadline] = useState<string>(
    user?.company?.loginConfig?.customHeadline || ''
  );
  const [portalNotice, setPortalNotice] = useState<string>(
    user?.company?.loginConfig?.customNotice || ''
  );
  const [savingPortal, setSavingPortal] = useState<boolean>(false);
  const [portalSuccess, setPortalSuccess] = useState<string>('');
  const [portalError, setPortalError] = useState<string>('');
  const [copiedPortalUrl, setCopiedPortalUrl] = useState<boolean>(false);

  // Global App Icon, Favicon & Logo Upload State (Developer ONLY)
  const brandLogoUrl = useBrandLogoUrl();
  const [uploadingBrand, setUploadingBrand] = useState<boolean>(false);
  const [resettingBrand, setResettingBrand] = useState<boolean>(false);
  const [brandSuccess, setBrandSuccess] = useState<string>('');
  const [brandError, setBrandError] = useState<string>('');
  const brandFileInputRef = useRef<HTMLInputElement | null>(null);
  const companyBrandFileInputRef = useRef<HTMLInputElement | null>(null);
  const systemBrandSectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const focusHandler = () => {
      systemBrandSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    try {
      if (sessionStorage.getItem('toms_focus_system_brand') === '1') {
        sessionStorage.removeItem('toms_focus_system_brand');
        setTimeout(focusHandler, 120);
      }
    } catch {}
    window.addEventListener('toms-focus-system-brand', focusHandler);
    return () => window.removeEventListener('toms-focus-system-brand', focusHandler);
  }, []);

  useEffect(() => {
    if (user?.loginId) {
      setCredNewLoginId(user.loginId);
    }
    setCredNewEmail(user?.email || '');
  }, [user?.loginId, user?.email]);

  useEffect(() => {
    if (user?.company) {
      setPortalSlug(user.company.slug || '');
      setPortalCode(user.company.companyCode || '');
      setPortalAuthMode(user.company.loginConfig?.authMode || 'both');
      setRequireCodeOnGlobal(Boolean(user.company.loginConfig?.requireCompanyCodeOnGlobal));
      setPortalHeadline(user.company.loginConfig?.customHeadline || '');
      setPortalNotice(user.company.loginConfig?.customNotice || '');
    }
  }, [user?.company]);

  const loadLocalStats = useCallback(async () => {
    try {
      const stats = await browserDb.getLocalStorageStats();
      setLocalStats(stats);
    } catch {}
  }, []);

  useDataSync(loadLocalStats, [
    'BOOKING_CREATED',
    'BOOKING_CANCELLED',
    'SCHEDULE_CREATED',
    'SCHEDULE_UPDATED',
    'SCHEDULE_DELETED',
    'VEHICLE_UPDATED',
    'COUNTER_UPDATED',
    'ROUTE_UPDATED',
    'FUEL_ENTRY_CREATED',
    'COMPANY_CHANGED',
    'VAULT_REHYDRATED',
  ]);

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const res = await api.getSettings();
        if (res.settings) {
          setSettings({
            companyName: res.settings.companyName || '',
            subTitle: res.settings.subTitle || '',
            hotline: res.settings.hotline || '',
            defaultFare: res.settings.defaultFare ?? 550,
            noticeText: res.settings.noticeText || '',
            currency: res.settings.currency || '৳',
            timezone: res.settings.timezone || 'Asia/Dhaka',
          });
        }
      } catch (err) {
        console.error('Failed to load settings:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchSettings();
    loadLocalStats();
  }, [loadLocalStats, activeCompanyId]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSuccessMsg('');
    setErrorMsg('');

    try {
      const res = await api.updateSettings(settings);
      if (res.settings) {
        setSettings({
          companyName: res.settings.companyName || '',
          subTitle: res.settings.subTitle || '',
          hotline: res.settings.hotline || '',
          defaultFare: res.settings.defaultFare ?? 550,
          noticeText: res.settings.noticeText || '',
          currency: res.settings.currency || '৳',
          timezone: res.settings.timezone || 'Asia/Dhaka',
        });
      }
      setSuccessMsg('সিস্টেম সেটিংস সফলভাবে সংরক্ষিত হয়েছে!');
      await loadLocalStats();
    } catch (err: any) {
      setErrorMsg(err.message || 'সেটিংস সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setCredError('');
    setCredSuccess('');

    if (!credCurrentSecret.trim()) {
      setCredError('যাচাইয়ের জন্য আপনার বর্তমান পাসওয়ার্ড অথবা পিন দিন।');
      return;
    }
    const cleanLoginId = credNewLoginId.trim();
    const cleanEmail = credNewEmail.trim().toLowerCase();
    const cleanPwd = credNewPassword.trim();
    const cleanConfirmPwd = credConfirmPassword.trim();
    const cleanPin = credNewPin.trim();

    if (!cleanLoginId || cleanLoginId.length < 3 || /\s/.test(cleanLoginId)) {
      setCredError('লগইন আইডি কমপক্ষে ৩ অক্ষরের হতে হবে এবং কোনো স্পেস থাকা যাবে না।');
      return;
    }
    if (canSetEmail && cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setCredError('সঠিক ইমেইল ঠিকানা লিখুন।');
      return;
    }
    if (cleanPwd) {
      if (cleanPwd.length < 4) {
        setCredError('নতুন পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে।');
        return;
      }
      if (cleanPwd !== cleanConfirmPwd) {
        setCredError('নতুন পাসওয়ার্ড ও নিশ্চিতকরণ পাসওয়ার্ড মিলছে না।');
        return;
      }
    }
    if (!credDisablePin && cleanPin) {
      if (cleanPin.length < 4 || cleanPin.length > 6 || !/^\d+$/.test(cleanPin)) {
        setCredError('নতুন পিন অবশ্যই ৪ থেকে ৬ ডিজিটের সংখ্যা হতে হবে।');
        return;
      }
      if (cleanPin !== credConfirmPin.trim()) {
        setCredError('নতুন পিন ও নিশ্চিতকরণ পিন মিলছে না।');
        return;
      }
    }
    if (credDisablePin && !user?.hasPassword && !cleanPwd) {
      setCredError('পিন লগইন বন্ধ করতে হলে আগে একটি পাসওয়ার্ড সেট করুন।');
      return;
    }

    setUpdatingCreds(true);
    try {
      const res = await updateOwnCredentials({
        currentSecret: credCurrentSecret.trim(),
        newLoginId: cleanLoginId,
        newEmail: canSetEmail ? cleanEmail : undefined,
        newPassword: cleanPwd || undefined,
        newPin: !credDisablePin && cleanPin ? cleanPin : undefined,
        disablePin: credDisablePin,
      });
      setCredSuccess(res?.message || 'আপনার ইমেইল, লগইন আইডি ও নিরাপত্তা তথ্য সফলভাবে আপডেট হয়েছে!');
      setCredCurrentSecret('');
      setCredNewPassword('');
      setCredConfirmPassword('');
      setCredNewPin('');
      setCredConfirmPin('');
      setCredDisablePin(false);
    } catch (err: any) {
      setCredError(err.message || 'লগইন তথ্য আপডেট করা যায়নি।');
    } finally {
      setUpdatingCreds(false);
    }
  };

  const handleSavePortalSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setPortalError('');
    setPortalSuccess('');
    setSavingPortal(true);
    try {
      const res = await api.updateCompanyLoginSettings({
        slug: portalSlug.trim(),
        companyCode: portalCode.trim().toUpperCase(),
        loginConfig: {
          authMode: portalAuthMode,
          requireCompanyCodeOnGlobal: requireCodeOnGlobal,
          customHeadline: portalHeadline.trim(),
          customNotice: portalNotice.trim(),
        },
      });
      if (res.company) {
        setPortalSlug(res.company.slug || '');
        setPortalCode(res.company.companyCode || '');
      }
      await refreshUser();
      setPortalSuccess(res.message || 'কোম্পানির নিজস্ব লগইন পোর্টাল ও নীতি সংরক্ষিত হয়েছে!');
    } catch (err: any) {
      setPortalError(err.message || 'পোর্টাল সেটিংস সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setSavingPortal(false);
    }
  };

  const portalUrl =
    typeof window !== 'undefined' && (portalSlug || user?.company?.slug)
      ? `${window.location.origin}/?company=${encodeURIComponent(portalSlug || user?.company?.slug || '')}`
      : '';

  const handleCopyPortalUrl = async () => {
    if (!portalUrl) return;
    try {
      await navigator.clipboard.writeText(portalUrl);
      setCopiedPortalUrl(true);
      setTimeout(() => setCopiedPortalUrl(false), 2000);
    } catch {}
  };

  const handleSaveLocalSnapshot = async () => {
    setSavingLocal(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const stats = await api.saveToLocalStorage();
      setLocalStats(stats);
      const sizeKb = Math.max(1, Math.round((stats.localStorageBytes || 0) / 1024));
      const scopeLabel = isSystemDeveloper
        ? `${toBengaliDigits(stats.companies)} টি কোম্পানি · ${toBengaliDigits(sizeKb)} KB`
        : `${toBengaliDigits(sizeKb)} KB`;
      setSuccessMsg(
        `সম্পূর্ণ ডাটাবেইজ স্ন্যাপশট (${scopeLabel}) ব্রাউজারের লোকাল স্টোরেজ ও ইনডেক্সডডিবিতে সংরক্ষিত হয়েছে!`
      );
    } catch (err: any) {
      setErrorMsg(err.message || 'লোকাল স্টোরেজে সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setSavingLocal(false);
    }
  };

  const handleDownloadBackupJson = async () => {
    setExportingJson(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const vault = await api.exportFullBackup();
      const jsonStr = JSON.stringify(vault, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const todayStr = new Date().toISOString().split('T')[0];
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `counter-backup-${todayStr}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
      setSuccessMsg('সম্পূর্ণ ব্যাকআপ ফাইল (.json) ডাউনলোড শুরু হয়েছে!');
    } catch (err: any) {
      setErrorMsg(err.message || 'ব্যাকআপ ফাইল ডাউনলোড করা যায়নি।');
    } finally {
      setExportingJson(false);
    }
  };

  const handleSelectRestoreFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg('');
    setSuccessMsg('');

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        const vault = parsed?.vault || parsed;
        if (!vault || typeof vault !== 'object' || (!Array.isArray(vault.companies) && !Array.isArray(vault.vehicles))) {
          setErrorMsg('নির্বাচিত ফাইলটি সঠিক ব্যাকআপ (.json) ফরম্যাটে নেই।');
          return;
        }
        const companiesCount = Array.isArray(vault.companies) ? vault.companies.length : 0;
        const recordsCount =
          (vault.counters?.length || 0) +
          (vault.vehicles?.length || 0) +
          (vault.routes?.length || 0) +
          (vault.schedules?.length || 0) +
          (vault.bookings?.length || 0) +
          (vault.reconciliations?.length || 0) +
          (vault.fuelEntries?.length || 0);

        setPendingRestoreVault({
          fileName: file.name,
          vault,
          companiesCount,
          recordsCount,
        });
      } catch {
        setErrorMsg('ব্যাকআপ JSON ফাইলটি পড়া যায়নি। অনুগ্রহ করে সঠিক ফাইল নির্বাচন করুন।');
      }
    };
    reader.readAsText(file);
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestoreVault) return;
    setRestoringBackup(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const result = await api.restoreFullBackup(pendingRestoreVault.vault);
      setPendingRestoreVault(null);
      await loadLocalStats();
      setSuccessMsg(
        `ব্যাকআপ থেকে ${toBengaliDigits(result.restoredCompanies)} টি কোম্পানি ও মোট ${toBengaliDigits(result.totalRestored)} টি রেকর্ড সফলভাবে রিস্টোর করা হয়েছে!`
      );
    } catch (err: any) {
      setErrorMsg(err.message || 'ব্যাকআপ রিস্টোর ব্যর্থ হয়েছে।');
    } finally {
      setRestoringBackup(false);
    }
  };

  const handleCleanupOrphans = async () => {
    setCleaningOrphans(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await api.cleanupOrphans();
      await loadLocalStats();
      const total = (res.serverRemoved || 0) + (res.browserRemoved || 0);
      if (total > 0) {
        setSuccessMsg(
          `পূর্ববর্তী মুছে যাওয়া কোম্পানির অবশিষ্ট ${toBengaliDigits(total)} টি অরফান রেকর্ড পরিষ্কার করা হয়েছে!`
        );
      } else {
        setSuccessMsg('ডাটাবেইজ ও ব্রাউজার স্টোরেজ সম্পূর্ণ পরিষ্কার আছে — কোনো অরফান ডাটা পাওয়া যায়নি।');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'অরফান ডাটা পরিষ্কার ব্যর্থ হয়েছে।');
    } finally {
      setCleaningOrphans(false);
    }
  };

  const readNormalizedImageDataUrl = (
    file: File,
    onReady: (dataUrl: string) => void,
    onFail: (message: string) => void
  ) => {
    const isImageFile =
      file.type.startsWith('image/') ||
      /\.(png|jpe?g|webp|gif|bmp|svg|avif|heic|ico)$/i.test(file.name);
    if (!isImageFile) {
      onFail('অনুগ্রহ করে PNG, JPG অথবা WEBP ফরম্যাটের ছবি নির্বাচন করুন।');
      return;
    }

    if (file.size > 20 * 1024 * 1024) {
      onFail('ছবির সাইজ ২০ মেগাবাইটের কম হতে হবে।');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = String(reader.result || '');
      if (!rawDataUrl) {
        onFail('ছবি ফাইলটি পড়া যায়নি।');
        return;
      }

      const isSvgFile = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
      const img = new Image();
      img.onload = () => {
        try {
          const MAX_DIM = 1024;
          let width = img.naturalWidth || img.width || (isSvgFile ? 1024 : 512);
          let height = img.naturalHeight || img.height || (isSvgFile ? 1024 : 512);
          if (isSvgFile && Math.max(width, height) < MAX_DIM) {
            const scale = MAX_DIM / Math.max(1, Math.max(width, height));
            width = Math.max(1, Math.round(width * scale));
            height = Math.max(1, Math.round(height * scale));
          } else if (width > MAX_DIM || height > MAX_DIM) {
            if (width >= height) {
              height = Math.max(1, Math.round((height * MAX_DIM) / width));
              width = MAX_DIM;
            } else {
              width = Math.max(1, Math.round((width * MAX_DIM) / height));
              height = MAX_DIM;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.clearRect(0, 0, width, height);
            ctx.drawImage(img, 0, 0, width, height);
            onReady(canvas.toDataURL('image/png'));
            return;
          }
        } catch {
          // Fall back to raw data URL
        }
        onReady(rawDataUrl);
      };
      img.onerror = () => {
        onFail('ছবি বা ভেক্টর ফাইলটি প্রসেস করা যায়নি। অনুগ্রহ করে PNG, JPG, WEBP অথবা পরিষ্কার SVG ফাইল দিন।');
      };
      img.src = rawDataUrl;
    };
    reader.onerror = () => {
      onFail('ছবি ফাইলটি পড়া যায়নি।');
    };
    reader.readAsDataURL(file);
  };

  const handleUploadBrandIcon = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !isSystemDeveloper) return;

    setBrandError('');
    setBrandSuccess('');
    setUploadingBrand(true);

    readNormalizedImageDataUrl(
      file,
      async (dataUrl) => {
        try {
          const res = await api.uploadBrandIcon(dataUrl);
          applyBrandVersionToDocument(res.version);
          await syncBrandAssetsFromServer(true);
          await refreshUser().catch(() => {});
          setBrandSuccess(
            'মূল সিস্টেম লোগো, অ্যাপ আইকন ও ফেবিকন সফলভাবে আপডেট হয়েছে! কোম্পানিগুলোর নিজস্ব লোগো অপরিবর্তিত রয়েছে।'
          );
        } catch (err: any) {
          setBrandError(err?.message || 'আইকন ও লোগো আপলোড ব্যর্থ হয়েছে।');
        } finally {
          setUploadingBrand(false);
        }
      },
      (msg) => {
        setBrandError(msg);
        setUploadingBrand(false);
      }
    );
  };

  const handleResetBrandIcon = async () => {
    if (!isSystemDeveloper) return;
    setResettingBrand(true);
    setBrandError('');
    setBrandSuccess('');
    try {
      const res = await api.resetBrandIcon();
      applyBrandVersionToDocument(res.version);
      await syncBrandAssetsFromServer(true);
      await refreshUser().catch(() => {});
      setBrandSuccess('মূল সিস্টেম আইকন ও লোগো ডিফল্ট অবস্থায় রিস্টোর করা হয়েছে!');
    } catch (err: any) {
      setBrandError(err?.message || 'ডিফল্ট লোগো রিস্টোর করা যায়নি।');
    } finally {
      setResettingBrand(false);
    }
  };

  const handleUploadCompanyLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isSystemDeveloper || !targetCompanyId) return;

    setBrandError('');
    setBrandSuccess('');
    setUploadingBrand(true);

    readNormalizedImageDataUrl(
      file,
      async (dataUrl) => {
        try {
          const res = await api.uploadCompanyLogo(dataUrl);
          if (res.company) {
            setCompanyPortalBrand(res.company);
          } else {
            setCompanyPortalBrand({
              id: targetCompanyId,
              slug: user?.company?.slug,
              name: user?.company?.name,
              logoUrl: res.logoUrl,
            });
          }
          await refreshUser().catch(() => {});
          setBrandSuccess(
            'আপনার কোম্পানির নিজস্ব লোগো ও পোর্টাল আইকন সফলভাবে আপডেট হয়েছে! মূল সিস্টেম বা অন্য কোম্পানির লোগো অপরিবর্তিত রয়েছে।'
          );
        } catch (err: any) {
          setBrandError(err?.message || 'কোম্পানির লোগো আপলোড ব্যর্থ হয়েছে।');
        } finally {
          setUploadingBrand(false);
        }
      },
      (msg) => {
        setBrandError(msg);
        setUploadingBrand(false);
      }
    );
  };

  const handleResetCompanyLogo = async () => {
    if (isSystemDeveloper || !targetCompanyId) return;
    setResettingBrand(true);
    setBrandError('');
    setBrandSuccess('');
    try {
      const res = await api.resetCompanyLogo();
      setCompanyPortalBrand(
        res.company || {
          id: targetCompanyId,
          slug: user?.company?.slug,
          name: user?.company?.name,
          logoUrl: '',
        }
      );
      await refreshUser().catch(() => {});
      setBrandSuccess('আপনার কোম্পানির কাস্টম লোগো রিসেট করা হয়েছে।');
    } catch (err: any) {
      setBrandError(err?.message || 'কোম্পানির লোগো রিসেট করা যায়নি।');
    } finally {
      setResettingBrand(false);
    }
  };

  const canManageBackup = isSystemDeveloper || isSystemAdmin;
  const formattedLocalTime = localStats?.updatedAt
    ? formatBengaliDateTime(localStats.updatedAt)
    : 'এখনো সংরক্ষিত হয়নি';

  return (
    <div className="max-w-3xl mx-auto space-y-3">
      {/* Compact Header */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="bg-[#1d4ed8] px-3 py-2.5 text-white flex items-center gap-2">
          <Settings className="w-4 h-4 text-[#93c5fd] shrink-0" />
          <div className="min-w-0">
            <h2 className="text-xs sm:text-sm font-bold leading-tight truncate">
              সিস্টেম কনফিগারেশন ও সেটিংস
            </h2>
            <p className="hidden sm:block text-[10px] text-[#dbeafe] leading-tight truncate">
              প্রতিষ্ঠানের নাম, সহায়তা হটলাইন, নোটিশ, একাউন্ট নিরাপত্তা ও ব্যাকআপ
            </p>
          </div>
        </div>
      </div>

      {successMsg && (
        <div className="p-2.5 bg-[#eff6ff] text-[#1e3a8a] rounded-xl text-xs font-semibold border border-[#bfdbfe] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4 shrink-0 text-[#1d4ed8]" />
            <span>{successMsg}</span>
          </div>
          <button type="button" onClick={() => setSuccessMsg('')} className="text-[#1d4ed8] hover:text-[#1e3a8a] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="p-2.5 bg-red-50 text-red-700 rounded-xl text-xs font-semibold border border-red-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
            <span>{errorMsg}</span>
          </div>
          <button type="button" onClick={() => setErrorMsg('')} className="text-red-600 hover:text-red-800 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <form onSubmit={handleSave} className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="bg-[#1d4ed8] px-3 py-2 text-white text-xs font-bold flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5">
            <Settings className="w-3.5 h-3.5 text-[#93c5fd]" />
            <span>
              {isSystemDeveloper && !activeCompanyId
                ? 'কেন্দ্রীয় প্ল্যাটফর্ম ও সিস্টেম সেটিংস'
                : 'প্রতিষ্ঠান ও অপারেশনাল সেটিংস'}
            </span>
          </div>
          {isSystemDeveloper && !activeCompanyId && (
            <span className="px-1.5 py-0.5 rounded bg-white/15 border border-white/25 text-[10px] font-bold">
              গ্লোবাল প্ল্যাটফর্ম
            </span>
          )}
        </div>
        <div className="p-3.5 space-y-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              {isSystemDeveloper && !activeCompanyId
                ? 'কেন্দ্রীয় প্ল্যাটফর্মের নাম (Global Platform)'
                : 'প্রতিষ্ঠানের নাম (Company Brand)'}
            </label>
            <input
              type="text"
              value={settings.companyName ?? ''}
              onChange={(e) => setSettings({ ...settings, companyName: e.target.value })}
              disabled={loading}
              className="w-full px-3 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-bold outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              উপ-শিরোনাম (Sub Title)
            </label>
            <input
              type="text"
              value={settings.subTitle ?? ''}
              onChange={(e) => setSettings({ ...settings, subTitle: e.target.value })}
              disabled={loading}
              className="w-full px-3 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              কেন্দ্রীয় সহায়তা হটলাইন
            </label>
            <input
              type="text"
              value={settings.hotline ?? ''}
              onChange={(e) => setSettings({ ...settings, hotline: e.target.value })}
              disabled={loading}
              className="w-full px-3 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-mono outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              ডিফল্ট ট্রিপ ভাড়া (৳)
            </label>
            <input
              type="number"
              value={settings.defaultFare ?? ''}
              onChange={(e) => setSettings({ ...settings, defaultFare: Number(e.target.value) })}
              disabled={loading}
              className="w-full px-3 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-bold tabular-nums outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
            />
          </div>
        </div>

        {/* Global Notice Text */}
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
            <Bell className="w-3.5 h-3.5 text-[#1d4ed8]" />
            <span>কাউন্টার নোটিশ বোর্ড বার্তা</span>
          </label>
          <textarea
            value={settings.noticeText ?? ''}
            onChange={(e) => setSettings({ ...settings, noticeText: e.target.value })}
            disabled={loading}
            className="w-full px-3 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
            rows={3}
            placeholder="কাউন্টার অপারেটরদের জন্য কোনো গুরুত্বপূর্ণ নোটিশ বা নির্দেশিকা..."
          />
        </div>

        {/* System Fixed Settings */}
        <div className="p-4 bg-[#f8fafc] rounded-2xl border border-slate-200 flex items-center justify-between gap-3 text-xs">
          <div>
            <span className="text-slate-500 font-medium">টাইমজোন (Timezone):</span>
            <div className="font-bold text-slate-800 text-sm mt-0.5">Asia/Dhaka (UTC+6)</div>
          </div>
        </div>

        {canAccessSettings && (
          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[44px] py-2.5 bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'সংরক্ষিত হচ্ছে...' : 'সেটিংস সংরক্ষণ করুন'}</span>
          </button>
        )}
        </div>
      </form>

      {/* Global Main System App Icon, Favicon & Logo Management (SYSTEM DEVELOPER ONLY) */}
      {isSystemDeveloper && (
        <div
          ref={systemBrandSectionRef}
          id="system-brand-uploader"
          className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden"
        >
          <div className="bg-[#1d4ed8] px-3 py-2 text-white flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold flex items-center gap-1.5">
              <ImageIcon className="w-3.5 h-3.5 text-[#93c5fd]" />
              <span>মূল সিস্টেম লোগো, অ্যাপ আইকন ও ফেবিকন (শুধুমাত্র ডেভেলপার)</span>
            </h3>
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/15 border border-white/25 text-[10px] font-mono font-bold">
              <Smartphone className="w-3 h-3" />
              <span>v{getCurrentBrandVersion()}</span>
            </span>
          </div>

          <div className="p-3.5 space-y-3">
            <p className="text-[11px] text-slate-600 leading-relaxed">
              এখান থেকে আপনার তৈরি <strong>Transport Organization Management System</strong>-এর মূল লোগো, মোবাইল অ্যাপ আইকন ও ফেবিকন আপলোড করুন। এটি লগইন পেইজ ও মূল পোর্টালে সাথে সাথে যুক্ত হবে (কোম্পানিগুলোর নিজস্ব লোগো আলাদা থাকবে)।
            </p>

            {/* Clear 3-Step Logo Change Guide for Developer */}
            <div className="bg-[#f8fafc] border border-slate-200 rounded-xl p-2.5 text-[11px] text-slate-700 space-y-1">
              <div className="font-bold text-slate-900">কীভাবে মূল লোগো পরিবর্তন করবেন:</div>
              <div>১. নিচের <strong>&ldquo;কাস্টম লোগো আপলোড করুন&rdquo;</strong> বাটনে ট্যাপ করে আপনার তৈরি PNG, JPG, WEBP অথবা SVG ফাইল নির্বাচন করুন (বর্গাকার ৫১২×৫১২px বা SVG হলে সবচেয়ে পরিষ্কার দেখাবে)।</div>
              <div>২. আপলোড শেষ হলে উপরের প্রিভিউ ও লগইন পেইজের লোগো স্বয়ংক্রিয়ভাবে পরিবর্তন হয়ে যাবে।</div>
              <div>৩. মোবাইলের হোম স্ক্রিনে ইনস্টল করা PWA আইকন পুরোনো দেখালে একবার অ্যাপটি মুছে ক্রোম থেকে পুনরায় ইনস্টল করলে নতুন আইকন ও স্প্ল্যাশ চলে আসবে।</div>
            </div>

            {brandSuccess && (
              <div className="p-2.5 bg-[#eff6ff] text-[#1e3a8a] rounded-xl text-xs font-semibold border border-[#bfdbfe] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle className="w-4 h-4 shrink-0 text-[#1d4ed8]" />
                  <span>{brandSuccess}</span>
                </div>
                <button type="button" onClick={() => setBrandSuccess('')} className="text-[#1d4ed8] cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {brandError && (
              <div className="p-2.5 bg-red-50 text-red-700 rounded-xl text-xs font-semibold border border-red-200 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                  <span>{brandError}</span>
                </div>
                <button type="button" onClick={() => setBrandError('')} className="text-red-600 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2 sm:gap-3 bg-[#f8fafc] border border-slate-200 rounded-xl p-3">
              <div className="flex flex-col items-center text-center gap-1.5">
                <img
                  src={brandLogoUrl}
                  alt="App Logo"
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl object-contain border border-slate-300 bg-white shadow-2xs"
                />
                <span className="text-[10px] font-bold text-slate-700">লগইন / মূল লোগো</span>
              </div>

              <div className="flex flex-col items-center text-center gap-1.5">
                <img
                  src={`/pwa-maskable-512x512.png?v=${encodeURIComponent(getCurrentBrandVersion())}`}
                  alt="Mobile App Icon"
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl object-contain border border-slate-300 bg-white shadow-2xs"
                />
                <span className="text-[10px] font-bold text-slate-700">মোবাইল অ্যাপ আইকন</span>
              </div>

              <div className="flex flex-col items-center text-center gap-1.5">
                <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl border border-slate-300 bg-white flex items-center justify-center shadow-2xs">
                  <img
                    src={`/favicon.png?v=${encodeURIComponent(getCurrentBrandVersion())}`}
                    alt="Favicon"
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 rounded object-contain"
                  />
                </div>
                <span className="text-[10px] font-bold text-slate-700">ব্রাউজার ফেবিকন</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="flex-1 min-h-[44px] px-4 py-2.5 bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shadow-xs">
                {uploadingBrand ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Upload className="w-4 h-4" />
                )}
                <span>
                  {uploadingBrand ? 'লোগো ও আইকন আপডেট হচ্ছে...' : 'কাস্টম লোগো আপলোড করুন (PNG/JPG/SVG)'}
                </span>
                <input
                  ref={brandFileInputRef}
                  type="file"
                  accept="image/*,.svg"
                  onChange={handleUploadBrandIcon}
                  disabled={uploadingBrand || resettingBrand}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                onClick={handleResetBrandIcon}
                disabled={uploadingBrand || resettingBrand}
                className="min-h-[44px] px-3.5 py-2.5 bg-[#f8fafc] hover:bg-[#eff6ff] text-slate-800 border border-slate-200 hover:border-[#bfdbfe] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <RotateCcw className={`w-3.5 h-3.5 text-[#1d4ed8] ${resettingBrand ? 'animate-spin' : ''}`} />
                <span>ডিফল্ট রিস্টোর</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Isolated Company-Only Logo & Portal Icon Management (Company Managers ONLY) */}
      {!isSystemDeveloper && isSystemAdmin && Boolean(targetCompanyId) && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="bg-[#1d4ed8] px-3 py-2 text-white flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold flex items-center gap-1.5">
              <ImageIcon className="w-3.5 h-3.5 text-[#93c5fd]" />
              <span>কোম্পানির নিজস্ব লোগো ও পোর্টাল আইকন</span>
            </h3>
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/15 border border-white/25 text-[10px] font-bold">
              <Smartphone className="w-3 h-3" />
              <span>{user?.company?.logoUrl ? 'কাস্টম লোগো' : 'ডিফল্ট সচল'}</span>
            </span>
          </div>

          <div className="p-3.5 space-y-3">
            <p className="text-[11px] text-slate-600 leading-relaxed">
              এখানে নতুন ছবি আপলোড করলে শুধুমাত্র আপনার কোম্পানি (<strong>{user?.company?.name || 'প্রতিষ্ঠান'}</strong>) এর লোগো, টিকিট, নিজস্ব পোর্টাল ও ইনস্টল করা PWA আইকন আপডেট হবে। মূল DATA CODE সিস্টেম বা অন্য কোম্পানির লোগো অপরিবর্তিত থাকবে।
            </p>

            {brandSuccess && (
              <div className="p-2.5 bg-[#eff6ff] text-[#1e3a8a] rounded-xl text-xs font-semibold border border-[#bfdbfe] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle className="w-4 h-4 shrink-0 text-[#1d4ed8]" />
                  <span>{brandSuccess}</span>
                </div>
                <button type="button" onClick={() => setBrandSuccess('')} className="text-[#1d4ed8] cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {brandError && (
              <div className="p-2.5 bg-red-50 text-red-700 rounded-xl text-xs font-semibold border border-red-200 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                  <span>{brandError}</span>
                </div>
                <button type="button" onClick={() => setBrandError('')} className="text-red-600 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2 sm:gap-3 bg-[#f8fafc] border border-slate-200 rounded-xl p-3">
              <div className="flex flex-col items-center text-center gap-1.5">
                <img
                  src={user?.company?.logoUrl || brandLogoUrl}
                  alt={user?.company?.name || 'Company Logo'}
                  className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl object-cover border border-slate-300 bg-white shadow-2xs"
                />
                <span className="text-[10px] font-bold text-slate-700">কোম্পানি লোগো</span>
              </div>

              <div className="flex flex-col items-center text-center gap-1.5">
                <img
                  src={
                    user?.company?.logoUrl && user.company.logoUrl.startsWith('data:image/')
                      ? getCompanyIconUrl(targetCompanyId!, 'pwa-maskable-512x512.png', user.company.logoUrl)
                      : user?.company?.logoUrl || `/pwa-maskable-512x512.png?v=${encodeURIComponent(getCurrentBrandVersion())}`
                  }
                  alt="Company PWA Icon"
                  className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl object-cover border border-slate-300 bg-white shadow-2xs"
                />
                <span className="text-[10px] font-bold text-slate-700">পোর্টাল অ্যাপ আইকন</span>
              </div>

              <div className="flex flex-col items-center text-center gap-1.5">
                <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl border border-slate-300 bg-white flex items-center justify-center shadow-2xs">
                  <img
                    src={
                      user?.company?.logoUrl && user.company.logoUrl.startsWith('data:image/')
                        ? getCompanyIconUrl(targetCompanyId!, 'favicon.png', user.company.logoUrl)
                        : user?.company?.logoUrl || `/favicon.png?v=${encodeURIComponent(getCurrentBrandVersion())}`
                    }
                    alt="Company Favicon"
                    className="w-8 h-8 rounded object-cover"
                  />
                </div>
                <span className="text-[10px] font-bold text-slate-700">পোর্টাল ফেবিকন</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="flex-1 min-h-[44px] px-4 py-2.5 bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shadow-xs">
                {uploadingBrand ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Upload className="w-4 h-4" />
                )}
                <span>
                  {uploadingBrand ? 'কোম্পানি লোগো আপডেট হচ্ছে...' : 'কোম্পানির লোগো আপলোড করুন'}
                </span>
                <input
                  ref={companyBrandFileInputRef}
                  type="file"
                  accept="image/*,.svg"
                  onChange={handleUploadCompanyLogo}
                  disabled={uploadingBrand || resettingBrand}
                  className="hidden"
                />
              </label>

              {Boolean(user?.company?.logoUrl) && (
                <button
                  type="button"
                  onClick={handleResetCompanyLogo}
                  disabled={uploadingBrand || resettingBrand}
                  className="min-h-[44px] px-3.5 py-2.5 bg-[#f8fafc] hover:bg-[#eff6ff] text-slate-800 border border-slate-200 hover:border-[#bfdbfe] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <RotateCcw className={`w-3.5 h-3.5 text-[#1d4ed8] ${resettingBrand ? 'animate-spin' : ''}`} />
                  <span>লোগো রিসেট</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Own Account Security — Email, Login ID, Custom Password & Optional PIN */}
      <form onSubmit={handleUpdateCredentials} className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="bg-[#1e3a8a] px-3 py-2 text-white flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5 text-[#93c5fd]" />
            <span>একাউন্ট নিরাপত্তা — ইমেইল, লগইন আইডি ও ইচ্ছেমতো পাসওয়ার্ড</span>
          </h3>
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/15 border border-white/25 text-[10px] font-bold">
            <Lock className="w-3 h-3" />
            <span>{user?.hasPassword ? 'পাসওয়ার্ড সক্রিয়' : 'পাসওয়ার্ড সেট করুন'}</span>
          </span>
        </div>
        <div className="p-3.5 space-y-3">
          <p className="text-[11px] text-slate-600">
            নিরাপত্তার জন্য ইমেইল, লগইন আইডি এবং নিজের ইচ্ছেমতো শক্তিশালী পাসওয়ার্ড সেট করুন (অক্ষর, সংখ্যা বা চিহ্ন সহ ৪+ অক্ষর)। চাইলে ৪-৬ সংখ্যার পিন ঐচ্ছিক রাখতে বা সম্পূর্ণ বন্ধ করতে পারেন।
          </p>

        {credSuccess && (
          <div className="p-3 bg-[#eff6ff] text-[#1e3a8a] rounded-xl text-xs font-semibold border border-[#bfdbfe] flex items-center gap-2">
            <CheckCircle className="w-4 h-4 shrink-0 text-[#1d4ed8]" />
            <span>{credSuccess}</span>
          </div>
        )}

        {credError && (
          <div className="p-3 bg-red-50 text-red-700 rounded-xl text-xs font-semibold border border-red-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
            <span>{credError}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              বর্তমান পাসওয়ার্ড অথবা পিন *
            </label>
            <div className="relative">
              <input
                type={showCurrentSecret ? 'text' : 'password'}
                value={credCurrentSecret}
                onChange={(e) => setCredCurrentSecret(e.target.value)}
                placeholder="আপনার বর্তমান পাসওয়ার্ড বা পিন"
                className="w-full px-3 pr-9 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-mono font-bold outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                required
              />
              <button
                type="button"
                onClick={() => setShowCurrentSecret((v) => !v)}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 hover:text-[#1d4ed8] cursor-pointer"
              >
                {showCurrentSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              লগইন আইডি (Login ID) *
            </label>
            <input
              type="text"
              value={credNewLoginId}
              onChange={(e) => setCredNewLoginId(e.target.value.replace(/\s+/g, ''))}
              placeholder="নতুন লগইন আইডি লিখুন"
              className="w-full px-3 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-mono font-bold outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
              required
            />
          </div>

          {canSetEmail && (
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-[#1d4ed8]" />
                <span>লগইন ইমেইল (Email — ইমেইল দিয়েও সরাসরি লগইন করা যাবে)</span>
              </label>
              <input
                type="email"
                value={credNewEmail}
                onChange={(e) => setCredNewEmail(e.target.value)}
                placeholder="যেমন: developer@domain.com"
                className="w-full px-3 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-mono font-bold outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              নতুন পাসওয়ার্ড (ইচ্ছেমতো, ৪+ অক্ষর)
            </label>
            <div className="relative">
              <input
                type={showNewPassword ? 'text' : 'password'}
                value={credNewPassword}
                onChange={(e) => setCredNewPassword(e.target.value)}
                placeholder="যেকোনো অক্ষর, সংখ্যা বা চিহ্ন"
                className="w-full px-3 pr-9 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-mono font-bold outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((v) => !v)}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 hover:text-[#1d4ed8] cursor-pointer"
              >
                {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              নতুন পাসওয়ার্ড নিশ্চিত করুন
            </label>
            <input
              type={showNewPassword ? 'text' : 'password'}
              value={credConfirmPassword}
              onChange={(e) => setCredConfirmPassword(e.target.value)}
              placeholder="পুনরায় পাসওয়ার্ড লিখুন"
              className="w-full px-3 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-mono font-bold outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8] disabled:opacity-50"
              disabled={!credNewPassword.trim()}
            />
          </div>
        </div>

        {/* Optional PIN Subsection */}
        <div className="p-3 bg-[#f8fafc] border border-slate-200 rounded-xl space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-800">
              ঐচ্ছিক পিন সেটিংস (৪-৬ ডিজিট)
            </span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#eff6ff] border border-[#bfdbfe] text-[#1d4ed8]">
              {user?.hasPin ? 'বর্তমানে পিন চালু আছে' : 'পিন বন্ধ (শুধু পাসওয়ার্ড)'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                নতুন ৪-৬ ডিজিট পিন (ঐচ্ছিক)
              </label>
              <input
                type="password"
                maxLength={6}
                value={credNewPin}
                onChange={(e) => setCredNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="পিন না বদলালে খালি রাখুন"
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono font-bold outline-none focus:ring-2 focus:ring-[#1d4ed8] disabled:opacity-50"
                disabled={credDisablePin}
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                নতুন পিন নিশ্চিত করুন
              </label>
              <input
                type="password"
                maxLength={6}
                value={credConfirmPin}
                onChange={(e) => setCredConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="নতুন পিন পুনরায় লিখুন"
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono font-bold outline-none focus:ring-2 focus:ring-[#1d4ed8] disabled:opacity-50"
                disabled={credDisablePin || !credNewPin.trim()}
              />
            </div>
          </div>

          {(user?.hasPassword || credNewPassword.trim().length >= 4) && (
            <label className="flex items-center gap-2 pt-1 text-xs font-bold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={credDisablePin}
                onChange={(e) => setCredDisablePin(e.target.checked)}
                className="w-4 h-4 accent-[#1d4ed8] rounded"
              />
              <span>পিন লগইন বন্ধ রাখুন (শুধু ইমেইল/আইডি ও পাসওয়ার্ড দিয়ে লগইন করবো)</span>
            </label>
          )}
        </div>

        <button
          type="submit"
          disabled={updatingCreds}
          className="w-full min-h-[44px] py-2.5 bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <KeyRound className="w-3.5 h-3.5" />
          <span>{updatingCreds ? 'আপডেট হচ্ছে...' : 'লগইন ও নিরাপত্তা তথ্য সংরক্ষণ করুন'}</span>
        </button>
        </div>
      </form>

      {/* Company Custom Login Portal & Security Policy (Company Managers ONLY) */}
      {!isSystemDeveloper && isSystemAdmin && Boolean(targetCompanyId) && (
        <form onSubmit={handleSavePortalSettings} className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="bg-[#1d4ed8] px-3 py-2 text-white flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-[#93c5fd]" />
              <span>কোম্পানির নিজস্ব লগইন পোর্টাল ও নীতি</span>
            </h3>
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/15 border border-white/25 text-[10px] font-bold">
              <ShieldCheck className="w-3 h-3" />
              <span>কাস্টম পোর্টাল</span>
            </span>
          </div>

          <div className="p-3.5 space-y-3.5">
            <p className="text-[11px] text-slate-600 leading-relaxed">
              আপনার কোম্পানির জন্য নিজস্ব ব্র্যান্ডেড লগইন লিংক এবং নিরাপত্তা নীতি নির্ধারণ করুন। এই লিংক থেকে ঢুকে ক্রোম থেকে হোম স্ক্রিনে অ্যাড করলে সরাসরি আপনার কোম্পানির নামে অ্যাপ ইনস্টল হবে।
            </p>

            {portalSuccess && (
              <div className="p-2.5 bg-[#eff6ff] text-[#1e3a8a] rounded-xl text-xs font-semibold border border-[#bfdbfe] flex items-center gap-2">
                <CheckCircle className="w-4 h-4 shrink-0 text-[#1d4ed8]" />
                <span>{portalSuccess}</span>
              </div>
            )}

            {portalError && (
              <div className="p-2.5 bg-red-50 text-red-700 rounded-xl text-xs font-semibold border border-red-200 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                <span>{portalError}</span>
              </div>
            )}

            {portalUrl && (
              <div className="p-3 bg-[#eff6ff] border border-[#bfdbfe] rounded-xl space-y-1.5">
                <div className="text-[11px] font-bold text-[#1e3a8a]">
                  আপনার কোম্পানির নিজস্ব লগইন ও ইনস্টল লিংক:
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={portalUrl}
                    className="flex-1 px-2.5 py-1.5 bg-white border border-[#bfdbfe] rounded-lg text-[11px] font-mono font-bold text-slate-900 outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleCopyPortalUrl}
                    className="px-3 py-1.5 bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    {copiedPortalUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedPortalUrl ? 'কপি হয়েছে' : 'লিংক কপি'}</span>
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  পোর্টাল স্লাগ (URL Slug)
                </label>
                <input
                  type="text"
                  value={portalSlug}
                  onChange={(e) => setPortalSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                  placeholder="যেমন: chandra-paribahan"
                  className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-mono font-bold outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  কোম্পানি কোড (Company Code)
                </label>
                <input
                  type="text"
                  value={portalCode}
                  onChange={(e) => setPortalCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))}
                  placeholder="যেমন: CHANDRA01"
                  className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-mono font-bold uppercase outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  অপারেটর / স্টাফ লগইন ধরন
                </label>
                <select
                  value={portalAuthMode}
                  onChange={(e) => setPortalAuthMode(e.target.value as any)}
                  className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-bold outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                >
                  <option value="both">পিন ও পাসওয়ার্ড উভয়ই সচল</option>
                  <option value="pin_only">শুধুমাত্র ৪-৬ ডিজিট পিন কোড</option>
                  <option value="password_only">শুধুমাত্র শক্তিশালী পাসওয়ার্ড</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  লগইন পেইজ শিরোনাম (Headline)
                </label>
                <input
                  type="text"
                  value={portalHeadline}
                  onChange={(e) => setPortalHeadline(e.target.value)}
                  placeholder="যেমন: কাউন্টার টিকেটিং ও ফ্লিট পোর্টাল"
                  className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                লগইন পেইজের ঘোষণা / নোটিশ (ঐচ্ছিক)
              </label>
              <input
                type="text"
                value={portalNotice}
                onChange={(e) => setPortalNotice(e.target.value)}
                placeholder="যেমন: কাউন্টার কর্মীরা নিজ নিজ আইডি ও পিন ব্যবহার করুন"
                className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
              />
            </div>

            <label className="flex items-center gap-2 p-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-bold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={requireCodeOnGlobal}
                onChange={(e) => setRequireCodeOnGlobal(e.target.checked)}
                className="w-4 h-4 accent-[#1d4ed8] rounded"
              />
              <span>গ্লোবাল লগইন পেইজে প্রবেশের সময় কোম্পানি কোড বাধ্যতামূলক করুন</span>
            </label>

            <button
              type="submit"
              disabled={savingPortal}
              className="w-full min-h-[44px] py-2.5 bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingPortal ? 'সংরক্ষণ হচ্ছে...' : 'লগইন পোর্টাল ও নীতি সংরক্ষণ করুন'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Local Storage & Backup Section */}
      {canManageBackup && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="bg-[#1d4ed8] px-3 py-2 text-white flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold flex items-center gap-1.5">
              <HardDrive className="w-3.5 h-3.5 text-[#93c5fd]" />
              <span>লোকাল স্টোরেজ ও ব্যাকআপ সংরক্ষণ</span>
            </h3>
            <span className="text-[10px] text-[#dbeafe] tabular-nums">
              শেষ: {formattedLocalTime} ·{' '}
              {localStats?.hasLocalBackup
                ? `${toBengaliDigits(Math.max(1, Math.round((localStats.localStorageBytes || 0) / 1024)))} KB`
                : 'স্ন্যাপশট নেই'}
            </span>
          </div>
          <div className="p-3.5 space-y-3">

          {/* Unboxed Inline Metadata Summary */}
          <div className="text-xs text-slate-600 bg-[#f8fafc] px-4 py-3 rounded-xl border border-slate-200 flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
            <span className="font-bold text-slate-800">সংরক্ষিত ডাটা:</span>
            {isSystemDeveloper ? (
              <>
                <span>নিবন্ধিত কোম্পানি {toBengaliDigits(localStats?.companies || 0)}</span>
                <span className="text-slate-300">·</span>
                <span className="text-[#1d4ed8] font-semibold">কোম্পানির অভ্যন্তরীণ ডাটা গোপন ও সুরক্ষিত</span>
              </>
            ) : (
              <>
                <span>গাড়ি {toBengaliDigits(localStats?.vehicles || 0)}</span>
                <span className="text-slate-300">·</span>
                <span>রুট {toBengaliDigits(localStats?.routes || 0)}</span>
                <span className="text-slate-300">·</span>
                <span>ট্রিপ {toBengaliDigits(localStats?.schedules || 0)}</span>
                <span className="text-slate-300">·</span>
                <span>বুকিং {toBengaliDigits(localStats?.bookings || 0)}</span>
                <span className="text-slate-300">·</span>
                <span>ট্রিপ সমন্বয় {toBengaliDigits(localStats?.reconciliations || 0)}</span>
                <span className="text-slate-300">·</span>
                <span>ফুয়েল লগ {toBengaliDigits(localStats?.fuelEntries || 0)}</span>
              </>
            )}
          </div>

          {/* Pending JSON Restore Confirmation Box */}
          {pendingRestoreVault && (
            <div className="p-4 bg-[#eff6ff] border border-[#bfdbfe] rounded-2xl space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 text-[#1e3a8a] font-bold text-xs">
                  <AlertTriangle className="w-4 h-4 text-[#1d4ed8] shrink-0" />
                  <span>ব্যাকআপ ফাইল রিস্টোর নিশ্চিতকরণ ({pendingRestoreVault.fileName})</span>
                </div>
                <button
                  type="button"
                  onClick={() => !restoringBackup && setPendingRestoreVault(null)}
                  className="text-[#1d4ed8] hover:text-[#1e3a8a] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="text-xs text-[#1e3a8a] leading-relaxed tabular-nums">
                এই ব্যাকআপ ফাইলে <strong>{toBengaliDigits(pendingRestoreVault.companiesCount)} টি কোম্পানি</strong> ও সংশ্লিষ্ট{' '}
                <strong>{toBengaliDigits(pendingRestoreVault.recordsCount)} টি রেকর্ড</strong> রয়েছে। রিস্টোর করলে বর্তমান ডাটাবেইজের সাথে যুক্ত হবে এবং সিস্টেম ডেভেলপার অ্যাকাউন্ট সুরক্ষিত থাকবে।
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingRestoreVault(null)}
                  disabled={restoringBackup}
                  className="px-3.5 py-2 bg-white hover:bg-[#f8fafc] text-slate-700 border border-slate-200 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  onClick={handleConfirmRestore}
                  disabled={restoringBackup}
                  className="px-4 py-2 bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{restoringBackup ? 'রিস্টোর হচ্ছে...' : 'এখনই রিস্টোর করুন'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={handleSaveLocalSnapshot}
              disabled={savingLocal}
              className="min-h-[44px] px-4 py-2.5 bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <HardDrive className={`w-4 h-4 ${savingLocal ? 'animate-pulse' : ''}`} />
              <span>{savingLocal ? 'জমা হচ্ছে...' : 'লোকাল স্টোরেজে ডাটা জমা করুন'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadBackupJson}
              disabled={exportingJson}
              className="min-h-[44px] px-4 py-2.5 bg-[#1e3a8a] hover:bg-[#1e40af] text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4 text-[#93c5fd]" />
              <span>{exportingJson ? 'প্রস্তুত হচ্ছে...' : 'ব্যাকআপ ফাইল ডাউনলোড (.JSON)'}</span>
            </button>

            {isSystemDeveloper && (
              <>
                <label className="px-4 py-2.5 bg-[#f8fafc] hover:bg-[#eff6ff] text-slate-800 border border-slate-200 hover:border-[#bfdbfe] rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer">
                  <Upload className="w-4 h-4 text-[#1d4ed8]" />
                  <span>ফাইল থেকে রিস্টোর করুন</span>
                  <input
                    ref={restoreInputRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={handleSelectRestoreFile}
                    className="hidden"
                  />
                </label>

                <button
                  type="button"
                  onClick={handleCleanupOrphans}
                  disabled={cleaningOrphans}
                  className="px-4 py-2.5 bg-[#f8fafc] hover:bg-[#eff6ff] text-slate-700 border border-slate-200 hover:border-[#bfdbfe] rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  {cleaningOrphans ? (
                    <RefreshCw className="w-4 h-4 animate-spin text-[#1d4ed8]" />
                  ) : (
                    <Database className="w-4 h-4 text-[#1d4ed8]" />
                  )}
                  <span>{cleaningOrphans ? 'পরিষ্কার হচ্ছে...' : 'অবশিষ্ট অরফান ডাটা পরিষ্কার'}</span>
                </button>
              </>
            )}

            {!isSystemDeveloper && (
              <button
                type="button"
                onClick={() => setShowPurgeTripsModal(true)}
                className="sm:col-span-2 min-h-[44px] px-4 py-2.5 bg-[#be123c] hover:bg-[#9f1239] text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>তারিখ অনুযায়ী পুরনো আপ ও ডাউন ট্রিপ মুছুন</span>
              </button>
            )}
          </div>
          </div>
        </div>
      )}

      {!isSystemDeveloper && (
        <PurgeTripsModal
          isOpen={showPurgeTripsModal}
          initialCutoffDate="2026-12-03"
          onClose={() => setShowPurgeTripsModal(false)}
          onPurged={async (summary) => {
            await loadLocalStats();
            setSuccessMsg(
              `${formatBengaliDate(summary.cutoffDate)} পর্যন্ত মোট ${toBengaliDigits(summary.deletedSchedules)}টি ট্রিপ (আপ: ${toBengaliDigits(summary.upTrips)}, ডাউন: ${toBengaliDigits(summary.downTrips)}) ও ${toBengaliDigits(summary.bookings)}টি বুকিং মুছে ফেলা হয়েছে। পরবর্তী ${toBengaliDigits(summary.preservedAfterCount)}টি ট্রিপ অক্ষত রয়েছে।`
            );
          }}
        />
      )}
    </div>
  );
};

