import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { api } from '../services/api.ts';
import type { Company } from '../types/index.ts';
import {
  KeyRound,
  User as UserIcon,
  ShieldAlert,
  ArrowRight,
  Lock,
  Eye,
  EyeOff,
  Building2,
  ShieldCheck,
  Briefcase,
  Code2,
  ChevronDown,
  ChevronUp,
  Globe,
  Megaphone,
  Sun,
  Moon,
  Download,
  Navigation,
  Truck,
} from 'lucide-react';
import { PWAInstallBanner } from '../components/PWAInstallBanner.tsx';
import { useBrandLogoUrl, setCompanyPortalBrand } from '../utils/brandAssets.ts';

type LoginRoleGroup =
  | 'counter_operator'
  | 'supervisor'
  | 'driver'
  | 'staff_manager'
  | 'advisor'
  | 'managers'
  | 'system_developer';

function extractPortalSlugFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const qSlug = params.get('company')?.trim();
    if (qSlug) return qSlug;

    const pathMatch = window.location.pathname.match(/^\/c\/([^/]+)/i);
    if (pathMatch && pathMatch[1]) {
      return decodeURIComponent(pathMatch[1].trim());
    }
  } catch {}
  return null;
}

export const LoginPage: React.FC = () => {
  const brandLogoUrl = useBrandLogoUrl();
  const { login } = useAuth();
  const { isDark, toggleTheme } = useTheme();

  const [portalSlug] = useState<string | null>(() => extractPortalSlugFromUrl());
  const [portalCompany, setPortalCompany] = useState<Company | null>(null);
  const [portalLoading, setPortalLoading] = useState<boolean>(() => Boolean(extractPortalSlugFromUrl()));
  const [portalError, setPortalError] = useState<string>('');

  const [loginRoleGroup, setLoginRoleGroup] = useState<LoginRoleGroup>('counter_operator');
  const [identifier, setIdentifier] = useState<string>('');
  const [secret, setSecret] = useState<string>('');
  const [showSecret, setShowSecret] = useState<boolean>(false);
  const [companyCode, setCompanyCode] = useState<string>('');
  const [showCompanyCodeField, setShowCompanyCodeField] = useState<boolean>(false);

  const [error, setError] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);

  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<any>(() =>
    typeof window !== 'undefined' ? (window as any).__deferredPwaPrompt || null : null
  );
  const [isAppStandalone, setIsAppStandalone] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as any).standalone === true
    );
  });

  useEffect(() => {
    const syncPrompt = () => {
      if ((window as any).__deferredPwaPrompt) {
        setDeferredInstallPrompt((window as any).__deferredPwaPrompt);
      }
    };
    const onPromptReady = (e: Event) => {
      e.preventDefault();
      (window as any).__deferredPwaPrompt = e;
      setDeferredInstallPrompt(e);
    };
    const onInstalled = () => {
      setIsAppStandalone(true);
      setDeferredInstallPrompt(null);
      (window as any).__deferredPwaPrompt = null;
    };
    syncPrompt();
    window.addEventListener('beforeinstallprompt', onPromptReady);
    window.addEventListener('vms-pwa-prompt-ready', syncPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPromptReady);
      window.removeEventListener('vms-pwa-prompt-ready', syncPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const handleDirectPwaInstall = async () => {
    const promptEvt = deferredInstallPrompt || (window as any).__deferredPwaPrompt;
    if (promptEvt) {
      try {
        await promptEvt.prompt();
        const choice = await promptEvt.userChoice;
        if (choice?.outcome === 'accepted') {
          setIsAppStandalone(true);
        }
        setDeferredInstallPrompt(null);
        (window as any).__deferredPwaPrompt = null;
        return;
      } catch {}
    }
    window.dispatchEvent(new CustomEvent('vms-open-pwa-install'));
  };

  useEffect(() => {
    let active = true;
    if (!portalSlug) {
      setPortalCompany(null);
      setPortalError('');
      setPortalLoading(false);
      setCompanyPortalBrand(null);
      return;
    }

    setPortalLoading(true);
    setPortalError('');
    api
      .getCompanyPortal(portalSlug)
      .then((res) => {
        if (!active) return;
        setPortalCompany(res.company);
        setCompanyPortalBrand({
          id: res.company.id,
          slug: res.company.slug || portalSlug,
          name: res.company.name,
          logoUrl: res.company.logoUrl,
        });
        setLoginRoleGroup((prev) => (prev === 'system_developer' ? 'counter_operator' : prev));
      })
      .catch((err: any) => {
        if (!active) return;
        setPortalCompany(null);
        setPortalError(err?.message || 'এই কোম্পানির লগইন পোর্টাল খুঁজে পাওয়া যায়নি।');
        setCompanyPortalBrand(null);
      })
      .finally(() => {
        if (active) setPortalLoading(false);
      });

    return () => {
      active = false;
    };
  }, [portalSlug]);

  const handleReturnToGlobalPortal = () => {
    setCompanyPortalBrand(null);
    window.location.assign('/');
  };

  const isCompanyPortal = Boolean(portalCompany);
  const authMode = portalCompany?.loginConfig?.authMode || 'both';
  const showPasswordOnlyHint =
    (isCompanyPortal && authMode === 'password_only' && loginRoleGroup !== 'managers') ||
    loginRoleGroup === 'system_developer';
  const showPinOnlyHint =
    isCompanyPortal && authMode === 'pin_only' && loginRoleGroup !== 'managers';

  const roleTabs: Array<{
    key: LoginRoleGroup;
    label: string;
    icon: React.ElementType;
    iconColorClass: string;
    glowClass: string;
    hideOnPortal?: boolean;
  }> = [
    {
      key: 'counter_operator',
      label: 'অপারেটর',
      icon: UserIcon,
      iconColorClass: 'text-[#1d63ff] dark:text-[#2b95ff]',
      glowClass: 'vms-glow-blue',
    },
    {
      key: 'supervisor',
      label: 'সুপারভাইজার',
      icon: Navigation,
      iconColorClass: 'text-[#00a854] dark:text-[#00ff7f]',
      glowClass: 'vms-glow-emerald',
    },
    {
      key: 'driver',
      label: 'ড্রাইভার',
      icon: Truck,
      iconColorClass: 'text-[#0091d5] dark:text-[#00f0ff]',
      glowClass: 'vms-glow-cyan',
    },
    {
      key: 'staff_manager',
      label: 'সমন্বয়ক/স্টাফ',
      icon: Briefcase,
      iconColorClass: 'text-[#d97706] dark:text-[#ffd000]',
      glowClass: 'vms-glow-amber',
    },
    {
      key: 'advisor',
      label: 'পরিচালক',
      icon: Eye,
      iconColorClass: 'text-[#9333ea] dark:text-[#c875ff]',
      glowClass: 'vms-glow-violet',
    },
    {
      key: 'managers',
      label: 'এডমিন / এমডি / ম্যানেজার',
      icon: ShieldCheck,
      iconColorClass: 'text-[#e11d48] dark:text-[#ff2e6a]',
      glowClass: 'vms-glow-rose',
    },
    {
      key: 'system_developer',
      label: 'ডেভেলপার',
      icon: Code2,
      iconColorClass: 'text-[#00a854] dark:text-[#00ff7f]',
      glowClass: 'vms-glow-emerald',
      hideOnPortal: true,
    },
  ];

  const visibleRoleTabs = roleTabs.filter((t) => !(isCompanyPortal && t.hideOnPortal));

  const identifierLabel =
    loginRoleGroup === 'counter_operator'
      ? 'কাউন্টার লগইন আইডি বা ইমেইল'
      : loginRoleGroup === 'supervisor'
      ? 'সুপারভাইজার লগইন আইডি বা ইমেইল'
      : loginRoleGroup === 'driver'
      ? 'ড্রাইভার লগইন আইডি বা ইমেইল'
      : loginRoleGroup === 'advisor'
      ? 'পরিচালক / এ্যাডভাইজার লগইন আইডি বা ইমেইল'
      : loginRoleGroup === 'system_developer'
      ? 'ডেভেলপার ইমেইল অথবা লগইন আইডি'
      : 'ইমেইল বা লগইন আইডি (Email / Login ID)';

  const identifierPlaceholder =
    loginRoleGroup === 'counter_operator'
      ? 'যেমন: counter01 বা ইমেইল'
      : loginRoleGroup === 'supervisor'
      ? 'যেমন: sup01 বা ইমেইল'
      : loginRoleGroup === 'driver'
      ? 'যেমন: drv01 বা ইমেইল'
      : loginRoleGroup === 'staff_manager'
      ? 'সমন্বয়ক, চেকার বা ফুয়েল ম্যানেজার আইডি'
      : loginRoleGroup === 'advisor'
      ? 'পরিচালক / এ্যাডভাইজার আইডি বা ইমেইল'
      : loginRoleGroup === 'system_developer'
      ? 'যেমন: dev@email.com বা admin'
      : 'সিস্টেম এডমিন / এমডি (১-৩) / ম্যানেজার আইডি';

  const secretLabel =
    loginRoleGroup === 'system_developer'
      ? 'পাসওয়ার্ড (অথবা ঐচ্ছিক পিন)'
      : showPinOnlyHint
      ? 'সিকিউর পিন কোড (৪-৬ ডিজিট)'
      : showPasswordOnlyHint
      ? 'লগইন পাসওয়ার্ড'
      : 'পাসওয়ার্ড অথবা পিন কোড';

  const secretPlaceholder =
    loginRoleGroup === 'system_developer'
      ? 'আপনার ইচ্ছেমতো পাসওয়ার্ড (অথবা পূর্বের পিন) লিখুন'
      : showPinOnlyHint
      ? 'আপনার ৪-৬ ডিজিটের পিন লিখুন'
      : showPasswordOnlyHint
      ? 'আপনার পাসওয়ার্ড লিখুন'
      : 'পাসওয়ার্ড বা ঐচ্ছিক ৪-৬ ডিজিটের পিন লিখুন';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!identifier.trim() || !secret.trim()) {
      setError('অনুগ্রহ করে লগইন আইডি/ইমেইল এবং পাসওয়ার্ড বা পিন কোড প্রদান করুন।');
      return;
    }

    setLoading(true);
    try {
      await login({
        identifier: identifier.trim(),
        secret: secret.trim(),
        loginRoleGroup,
        companySlug: portalCompany?.slug || undefined,
        companyCode: !isCompanyPortal && companyCode.trim() ? companyCode.trim().toUpperCase() : undefined,
      });
    } catch (err: any) {
      if (
        !isCompanyPortal &&
        loginRoleGroup !== 'system_developer' &&
        String(err?.message || '').includes('কোম্পানি কোড')
      ) {
        setShowCompanyCodeField(true);
      }
      setError(err.message || 'ভুল লগইন তথ্য! অনুগ্রহ করে সঠিক তথ্য প্রদান করুন।');
    } finally {
      setLoading(false);
    }
  };

  const activeLogo = portalCompany?.logoUrl || brandLogoUrl;
  const headerTitle = portalCompany?.name || 'Transport Organization Management System';
  const headerSubtitle = portalCompany
    ? portalCompany.loginConfig?.customHeadline ||
      `${portalCompany.address ? portalCompany.address + ' · ' : ''}অফিশিয়াল টিকেটিং ও ফ্লিট পোর্টাল`
    : 'স্মার্ট বাস ও কাউন্টার টিকেটিং ম্যানেজমেন্ট';

  return (
    <div className="min-h-[100dvh] bg-[#f3f6fb] dark:bg-[#060b14] text-slate-900 dark:text-white flex flex-col">
      <PWAInstallBanner hideTopBanner />

      <div className="flex-1 flex flex-col items-center justify-center p-3 sm:p-5">
        <div className="w-full max-w-[430px] relative">
          {/* Outer Beveled Login Plate Card */}
          <div className="vms-bevel-plate rounded-[8px] overflow-hidden">
            {/* Top Bar inside Login Form: Small "ইন্সটল" button on top-left & Theme Toggle on top-right */}
            <div className="px-4 pt-3.5 pb-2 border-b border-[#e2e9f3] dark:border-[#16243d] flex items-center justify-between gap-2 bg-gradient-to-b from-[#ffffff] to-[#f7faff] dark:from-[#0f192c] dark:to-[#0a1220]">
              <div className="flex items-center gap-2 min-w-0">
                {!isAppStandalone ? (
                  <button
                    type="button"
                    onClick={handleDirectPwaInstall}
                    className="vms-bevel-btn vms-glow-emerald px-2.5 py-1.5 rounded-[6px] text-[11px] font-extrabold flex items-center gap-1.5 cursor-pointer shrink-0"
                    title="অ্যাপ ইন্সটল করুন"
                  >
                    <Download className="w-3.5 h-3.5 text-[#00a854] dark:text-[#00ff7f] shrink-0" />
                    <span className="vms-neon-label">ইন্সটল</span>
                  </button>
                ) : (
                  <span className="px-2.5 py-1 vms-info-chip text-[10.5px] font-bold flex items-center gap-1">
                    <Lock className="w-3 h-3 text-[#00a854] dark:text-[#00ff7f]" />
                    <span>পোর্টাল</span>
                  </span>
                )}
              </div>

              <div className="text-[10.5px] font-extrabold tracking-wide text-slate-700 dark:text-[#94a3b8] truncate">
                {isCompanyPortal ? 'কোম্পানি পোর্টাল লগইন' : 'নিরাপদ লগইন'}
              </div>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label={isDark ? 'লাইট মোড' : 'ডার্ক মোড'}
                title={isDark ? 'লাইট মোড' : 'ডার্ক মোড'}
                className="vms-bevel-btn vms-glow-amber w-8 h-8 rounded-[6px] flex items-center justify-center cursor-pointer shrink-0"
              >
                {isDark ? (
                  <Sun className="w-4 h-4 text-[#ffd000]" />
                ) : (
                  <Moon className="w-4 h-4 text-[#d97706]" />
                )}
              </button>
            </div>

            {/* Brand Logo & Company Title Header */}
            <div className="px-5 pt-4 pb-3 text-center border-b border-[#e5ecf5] dark:border-[#15233b]">
              <div className="w-16 h-16 mx-auto rounded-[8px] p-1 vms-bevel-card flex items-center justify-center">
                <img
                  src={activeLogo}
                  alt={headerTitle}
                  referrerPolicy="no-referrer"
                  className="w-full h-full rounded-[6px] object-contain bg-white dark:bg-[#0b1424]"
                />
              </div>

              <h1 className="mt-2.5 text-base sm:text-lg font-black text-slate-950 dark:text-white tracking-tight leading-snug">
                {headerTitle}
              </h1>

              {portalCompany ? (
                <p className="text-xs font-bold text-[#1d63ff] dark:text-[#389bff] mt-0.5">
                  {headerSubtitle}
                </p>
              ) : (
                <p className="text-[11px] font-bold text-[#1d63ff] dark:text-[#389bff] mt-0.5">
                  {headerSubtitle}
                </p>
              )}

              {portalCompany?.phone && (
                <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 vms-info-chip text-[11px] font-bold font-mono">
                  <Building2 className="w-3 h-3 text-[#00a854] dark:text-[#00ff7f]" />
                  <span>হটলাইন: {portalCompany.phone}</span>
                </div>
              )}
            </div>

            {/* Form Body */}
            <div className="p-4 sm:p-5 space-y-3.5">
              {portalLoading ? (
                <div className="py-8 text-center space-y-2">
                  <div className="w-6 h-6 border-2 border-[#2563eb] dark:border-[#00e5ff] border-t-transparent rounded-full animate-spin mx-auto" />
                  <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    কোম্পানি লগইন পোর্টাল লোড হচ্ছে...
                  </div>
                </div>
              ) : portalError ? (
                <div className="space-y-4 py-2 text-center">
                  <div className="p-3 bg-rose-50 dark:bg-rose-950/35 text-[#e11d48] dark:text-[#ff3b6b] rounded-[6px] text-xs font-semibold flex items-center justify-center gap-2 border border-[#e11d48]/40">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>{portalError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleReturnToGlobalPortal}
                    className="w-full min-h-[42px] py-2 vms-bevel-btn vms-glow-blue rounded-[6px] text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Globe className="w-4 h-4 text-[#2563eb] dark:text-[#38bdf8]" />
                    <span className="vms-neon-label">মূল সিস্টেম লগইন পোর্টালে ফিরে যান</span>
                  </button>
                </div>
              ) : (
                <>
                  {portalCompany?.loginConfig?.customNotice && (
                    <div className="p-2.5 vms-bevel-card rounded-[6px] text-[11px] font-semibold text-slate-800 dark:text-slate-200 flex items-start gap-2">
                      <Megaphone className="w-4 h-4 text-[#059669] dark:text-[#10e888] shrink-0 mt-0.5" />
                      <span className="leading-relaxed">{portalCompany.loginConfig.customNotice}</span>
                    </div>
                  )}

                  {/* Role-Based Selector Plate Tray (3D Bevel Buttons with Multi-Color Outer Glow) */}
                  <div>
                    <div className="text-[11px] font-extrabold text-slate-800 dark:text-slate-200 mb-1.5">
                      আপনার ভূমিকা (Role) নির্বাচন করে লগইন করুন
                    </div>
                    <div
                      className={`p-1.5 rounded-[8px] vms-tab-group grid gap-1.5 ${
                        visibleRoleTabs.length >= 4 ? 'grid-cols-2' : 'grid-cols-3'
                      }`}
                    >
                      {visibleRoleTabs.map((tab) => {
                        const Icon = tab.icon;
                        const isActive = loginRoleGroup === tab.key;
                        return (
                          <button
                            key={tab.key}
                            type="button"
                            onClick={() => {
                              setLoginRoleGroup(tab.key);
                              setError('');
                            }}
                            className={`px-2.5 py-2 rounded-[6px] text-[11px] transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                              isActive
                                ? `vms-bevel-btn vms-bevel-btn-active ${tab.glowClass} vms-glow-active font-extrabold`
                                : `vms-bevel-btn ${tab.glowClass} font-bold`
                            }`}
                          >
                            <Icon className={`w-3.5 h-3.5 shrink-0 ${tab.iconColorClass}`} />
                            <span className={`truncate ${isActive ? '' : 'vms-neon-label'}`}>
                              {tab.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {error && (
                    <div className="p-2.5 bg-rose-50 dark:bg-rose-950/40 text-[#e11d48] dark:text-[#ff3b6b] rounded-[6px] text-xs font-bold flex items-center gap-2 border border-[#e11d48]/40 dark:border-[#ff2e63]/50">
                      <ShieldAlert className="w-4 h-4 shrink-0" />
                      <span>{error}</span>
                    </div>
                  )}

                  <form onSubmit={handleSubmit} className="space-y-3">
                    <div>
                      <label className="block text-[11px] font-extrabold text-slate-800 dark:text-slate-200 mb-1">
                        {identifierLabel}
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                          <UserIcon className="w-4 h-4 text-[#059669] dark:text-[#10e888]" />
                        </div>
                        <input
                          type="text"
                          value={identifier}
                          onChange={(e) => setIdentifier(e.target.value)}
                          placeholder={identifierPlaceholder}
                          className="w-full pl-9 pr-3 py-2.5 bg-[#f8fafd] dark:bg-[#0b1424] border border-[#cbd7e6] dark:border-[#1e3150] rounded-[6px] text-xs text-slate-950 dark:text-white font-semibold font-mono focus:bg-white dark:focus:bg-[#0e192d] focus:outline-none focus:border-[#2563eb] dark:focus:border-[#2b7fff] transition-all"
                          autoComplete="username"
                          required
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-extrabold text-slate-800 dark:text-slate-200 mb-1">
                        {secretLabel}
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                          <KeyRound className="w-4 h-4 text-[#2563eb] dark:text-[#00e5ff]" />
                        </div>
                        <input
                          type={showSecret ? 'text' : 'password'}
                          inputMode={showPinOnlyHint ? 'numeric' : 'text'}
                          value={secret}
                          onChange={(e) => setSecret(e.target.value)}
                          placeholder={secretPlaceholder}
                          className="w-full pl-9 pr-9 py-2.5 bg-[#f8fafd] dark:bg-[#0b1424] border border-[#cbd7e6] dark:border-[#1e3150] rounded-[6px] text-xs text-slate-950 dark:text-white font-bold font-mono focus:bg-white dark:focus:bg-[#0e192d] focus:outline-none focus:border-[#2563eb] dark:focus:border-[#2b7fff] transition-all"
                          autoComplete="current-password"
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowSecret((prev) => !prev)}
                          className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 dark:text-slate-300 hover:text-[#2563eb] dark:hover:text-[#00e5ff] cursor-pointer"
                          aria-label={showSecret ? 'লুকান' : 'দেখুন'}
                        >
                          {showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    {!isCompanyPortal && loginRoleGroup !== 'system_developer' && (
                      <div>
                        <button
                          type="button"
                          onClick={() => setShowCompanyCodeField((v) => !v)}
                          className="text-[11px] font-bold text-[#2563eb] dark:text-[#38bdf8] hover:text-[#059669] dark:hover:text-[#10e888] flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <Building2 className="w-3.5 h-3.5" />
                          <span>কোম্পানি কোড দিয়ে প্রবেশ করতে চান?</span>
                          {showCompanyCodeField ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>

                        {showCompanyCodeField && (
                          <input
                            type="text"
                            value={companyCode}
                            onChange={(e) => setCompanyCode(e.target.value.toUpperCase())}
                            placeholder="যেমন: CHANDRA01"
                            className="mt-1.5 w-full px-3 py-2.5 bg-[#f8fafd] dark:bg-[#0b1424] border border-[#cbd7e6] dark:border-[#1e3150] rounded-[6px] text-xs text-slate-950 dark:text-white font-mono font-bold uppercase focus:bg-white dark:focus:bg-[#0e192d] focus:outline-none focus:border-[#2563eb] dark:focus:border-[#2b7fff]"
                          />
                        )}
                      </div>
                    )}

                    {/* Beveled Submit Button matching Switchboard/Sidebar keycap style */}
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full min-h-[44px] mt-1 py-2.5 vms-bevel-btn vms-glow-blue rounded-[6px] text-xs sm:text-sm font-extrabold active:translate-y-[1px] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      {loading ? (
                        <span className="vms-neon-label">যাচাই করা হচ্ছে...</span>
                      ) : (
                        <>
                          <span className="vms-neon-label">
                            {portalCompany
                              ? `${portalCompany.name}-এ প্রবেশ করুন`
                              : 'নিরাপদ লগইন করুন'}
                          </span>
                          <ArrowRight className="w-4 h-4 text-[#1d63ff] dark:text-[#2b95ff]" />
                        </>
                      )}
                    </button>
                  </form>
                </>
              )}
            </div>
          </div>

          <div className="mt-3 text-center text-[11px] text-slate-600 dark:text-slate-400 font-bold flex items-center justify-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-[#00a854] dark:text-[#00ff7f]" />
            <span>সার্ভার-সাইড এনক্রিপ্টেড পাসওয়ার্ড ও পিন ভেরিফিকেশন সচল</span>
          </div>
        </div>
      </div>
    </div>
  );
};
