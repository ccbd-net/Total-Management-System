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
  Smartphone,
  Laptop,
  Apple,
  Download,
  CheckCircle2,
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

  const [portalSlug, setPortalSlug] = useState<string | null>(() => extractPortalSlugFromUrl());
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

  // Collapsible App Install Guide state
  const [installGuideOpen, setInstallGuideOpen] = useState<boolean>(false);
  const [installPlatformTab, setInstallPlatformTab] = useState<'android' | 'ios' | 'desktop'>(() => {
    if (typeof window === 'undefined') return 'android';
    const ua = window.navigator.userAgent.toLowerCase();
    if (/iphone|ipad|ipod/.test(ua)) return 'ios';
    if (/android/.test(ua)) return 'android';
    return 'desktop';
  });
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
    if (!promptEvt) return;
    try {
      await promptEvt.prompt();
      const choice = await promptEvt.userChoice;
      if (choice?.outcome === 'accepted') {
        setIsAppStandalone(true);
      }
      setDeferredInstallPrompt(null);
      (window as any).__deferredPwaPrompt = null;
    } catch {}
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
    setPortalSlug(null);
    setPortalCompany(null);
    setPortalError('');
    setCompanyPortalBrand(null);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('company');
      if (url.pathname.startsWith('/c/')) {
        url.pathname = '/';
      }
      window.history.replaceState({}, '', url.toString());
    } catch {}
  };

  const isCompanyPortal = Boolean(portalCompany);
  const authMode = portalCompany?.loginConfig?.authMode || 'both';
  const showPasswordOnlyHint =
    (isCompanyPortal && authMode === 'password_only' && loginRoleGroup !== 'managers') ||
    loginRoleGroup === 'system_developer';
  const showPinOnlyHint =
    isCompanyPortal &&
    authMode === 'pin_only' &&
    loginRoleGroup !== 'managers';

  const roleTabs: Array<{
    key: LoginRoleGroup;
    label: string;
    icon: React.ElementType;
    hideOnPortal?: boolean;
  }> = [
    { key: 'counter_operator', label: 'অপারেটর', icon: UserIcon },
    { key: 'supervisor', label: 'সুপারভাইজার', icon: Navigation },
    { key: 'driver', label: 'ড্রাইভার', icon: Truck },
    { key: 'staff_manager', label: 'সমন্বয়ক/স্টাফ', icon: Briefcase },
    { key: 'advisor', label: 'এ্যাডভাইজার', icon: Eye },
    { key: 'managers', label: 'ম্যানেজার (১/২/৩)', icon: ShieldCheck },
    { key: 'system_developer', label: 'ডেভেলপার', icon: Code2, hideOnPortal: true },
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
      ? 'এ্যাডভাইজার (শেয়ারহোল্ডার) লগইন আইডি বা ইমেইল'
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
      ? 'শেয়ারহোল্ডার / এ্যাডভাইজার আইডি বা ইমেইল'
      : loginRoleGroup === 'system_developer'
      ? 'যেমন: dev@email.com বা admin'
      : 'যেমন: manager@company.com বা লগইন আইডি';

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
    : 'Transport Org · স্মার্ট বাস ও কাউন্টার টিকেটিং ম্যানেজমেন্ট';

  return (
    <div className="min-h-[100dvh] bg-[#e9eef5] dark:bg-[#060d1b] text-slate-900 dark:text-slate-100 flex flex-col justify-between">
      <PWAInstallBanner />

      <div className="w-full max-w-md mx-auto my-auto p-3 sm:p-4">
        {/* Main 3D Soft Bevel Portal Card */}
        <div className="rounded-3xl overflow-hidden relative bg-gradient-to-b from-[#f8fbff] to-[#edf2f8] dark:from-[#10203d] dark:to-[#081226] border border-white/90 dark:border-[#223e6e] shadow-[0_14px_34px_rgba(15,23,42,0.12),inset_0_2px_0_rgba(255,255,255,0.9)] dark:shadow-[0_14px_34px_rgba(2,6,23,0.75),inset_0_2px_0_rgba(255,255,255,0.08)]">
          {/* 4-Color Vector Top Accent Bar (Red · Yellow · Green · Blue) */}
          <div className="grid grid-cols-4 h-1.5 w-full">
            <div className="bg-[#dc2626]" />
            <div className="bg-[#eab308]" />
            <div className="bg-[#16a34a]" />
            <div className="bg-[#2563eb]" />
          </div>

          {/* Hero Header (Light Ash Bevel Day | Seat-Plan Night) */}
          <div className="relative bg-gradient-to-b from-[#eef2f6] via-[#e2e8f0] to-[#d5dde7] dark:from-[#213761] dark:via-[#1b2f57] dark:to-[#152647] border-b border-[#cbd5e1] dark:border-[#4163a1] shadow-[inset_0_2px_0_rgba(255,255,255,0.95),inset_0_-3px_6px_rgba(148,163,184,0.28)] dark:shadow-none px-5 pt-4 pb-12 text-center overflow-hidden">
            {/* Theme Toggle (3D Bevel Circle) */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'লাইট মোড' : 'ডার্ক মোড'}
              className="absolute top-3.5 right-3.5 z-20 w-9 h-9 rounded-full bg-gradient-to-b from-[#ffffff] to-[#e7eef7] hover:to-[#dce7f5] border border-[#b6c5d8] shadow-[inset_0_1.5px_0_#ffffff,inset_0_-2px_0_rgba(148,163,184,0.26),0_3px_8px_rgba(15,23,42,0.12)] dark:bg-none dark:border-[#496dad] dark:bg-[#1b2f57] dark:hover:bg-[#243d6b] dark:shadow-[inset_0_1.5px_0_rgba(255,255,255,0.45),0_3px_8px_rgba(15,23,42,0.2)] flex items-center justify-center cursor-pointer transition-all"
            >
              {isDark ? (
                <Sun className="w-4 h-4 text-amber-300" />
              ) : (
                <Moon className="w-4 h-4 text-[#1e3a8a]" />
              )}
            </button>

            <div className="relative z-10 flex flex-col items-center">
              <span className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-gradient-to-b from-[#ffffff] to-[#edf2f7] dark:bg-none dark:bg-[#0f1f3d]/85 border border-[#b6c5d8] dark:border-[#496dad] shadow-[inset_0_1.5px_0_#ffffff,0_2px_5px_rgba(15,23,42,0.08)] dark:shadow-none text-[10px] font-extrabold tracking-wider uppercase text-slate-800 dark:text-[#ccf8ff]">
                <Lock className="w-2.5 h-2.5 text-[#0284c7] dark:text-[#22ff66]" />
                <span>{isCompanyPortal ? 'কোম্পানি পোর্টাল লগইন' : 'ডিজিটাল পরিবহন পোর্টাল'}</span>
              </span>
            </div>

            {/* Smooth Curved Wave Cutout + Subtle Bevel Rim at Bottom of Header */}
            <svg
              viewBox="0 0 400 38"
              preserveAspectRatio="none"
              className="absolute bottom-0 left-0 w-full h-8 pointer-events-none"
              aria-hidden="true"
            >
              <path
                d="M0,12 C110,40 290,40 400,12 L400,38 L0,38 Z"
                className="fill-[#f6f9fd] dark:fill-[#10203d]"
              />
              <path
                d="M0,12 C110,40 290,40 400,12"
                fill="none"
                strokeWidth="1.5"
                className="stroke-[#cbd5e1] dark:stroke-[#4163a1]/60"
              />
            </svg>
          </div>

          {/* Overlapping Elevated Logo Medallion & Brand Title */}
          <div className="relative z-10 -mt-11 px-5 text-center">
            <div className="w-20 h-20 mx-auto rounded-2xl p-1.5 bg-white dark:bg-[#0e1d3a] border-2 border-white/95 dark:border-[#496dad] shadow-[0_8px_20px_rgba(15,23,42,0.12),inset_0_1px_0_#ffffff] dark:shadow-[0_8px_20px_rgba(2,6,23,0.75)]">
              <img
                src={activeLogo}
                alt={headerTitle}
                referrerPolicy="no-referrer"
                className="w-full h-full rounded-xl object-contain bg-[#f8fafc] dark:bg-[#152647]"
              />
            </div>

            <h1 className="mt-2.5 text-base sm:text-lg font-black text-slate-950 dark:text-white tracking-tight leading-snug text-balance">
              {headerTitle}
            </h1>

            {portalCompany ? (
              <p className="text-xs font-bold text-[#1d4ed8] dark:text-[#5ceeff] mt-0.5">
                {headerSubtitle}
              </p>
            ) : (
              <p className="text-[11.5px] font-extrabold mt-0.5">
                <span className="text-[#dc2626] dark:text-[#ff4d6d]">স্মার্ট বাস</span>{' '}
                <span className="text-[#15803d] dark:text-[#22ff66]">ও কাউন্টার টিকেটিং</span>{' '}
                <span className="text-[#1d4ed8] dark:text-[#5ceeff]">ম্যানেজমেন্ট · Data&Code</span>
              </p>
            )}

            {portalCompany?.phone && (
              <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/80 dark:bg-[#1b2f57] border border-[#cbd5e1] dark:border-[#496dad] text-[11px] font-bold text-[#1e3a8a] dark:text-[#ccf8ff] font-mono shadow-2xs">
                <Building2 className="w-3 h-3 text-[#16a34a] dark:text-[#22ff66]" />
                <span>হটলাইন: {portalCompany.phone}</span>
              </div>
            )}
          </div>

          {/* Form Body */}
          <div className="px-5 pt-4 pb-5 sm:px-6 sm:pb-6">
            {portalLoading ? (
              <div className="py-8 text-center space-y-2">
                <div className="w-6 h-6 border-2 border-[#00d95f] dark:border-[#00e5ff] border-t-transparent rounded-full animate-spin mx-auto" />
                <div className="text-xs font-bold text-slate-700 dark:text-slate-300">কোম্পানি লগইন পোর্টাল লোড হচ্ছে...</div>
              </div>
            ) : portalError ? (
              <div className="space-y-4 py-2 text-center">
                <div className="p-3 bg-white/80 dark:bg-[#0b162c] text-[#dc2626] dark:text-[#ff4d6d] rounded-2xl text-xs font-semibold flex items-center justify-center gap-2 border border-[#dc2626]/40">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>{portalError}</span>
                </div>
                <button
                  type="button"
                  onClick={handleReturnToGlobalPortal}
                  className="w-full min-h-[44px] py-2.5 bg-gradient-to-b from-[#2563eb] via-[#1d4ed8] to-[#1e40af] dark:from-[#2a4475] dark:via-[#213761] dark:to-[#1b2f57] border border-[#1e40af] dark:border-[#496dad] text-white rounded-full text-xs font-bold flex items-center justify-center gap-2 cursor-pointer shadow-[inset_0_1.5px_0_rgba(255,255,255,0.35),0_4px_12px_rgba(29,78,216,0.28)]"
                >
                  <Globe className="w-4 h-4" />
                  <span>মূল সিস্টেম লগইন পোর্টালে ফিরে যান</span>
                </button>
              </div>
            ) : (
              <>
                {portalCompany?.loginConfig?.customNotice && (
                  <div className="mb-3.5 p-2.5 bg-white/80 dark:bg-[#0b162c] border border-[#cbd5e1] dark:border-[#1e3358] rounded-2xl text-[11px] font-semibold text-[#1e3a8a] dark:text-[#ccf8ff] flex items-start gap-2">
                    <Megaphone className="w-4 h-4 text-[#16a34a] dark:text-[#22ff66] shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{portalCompany.loginConfig.customNotice}</span>
                  </div>
                )}

                {/* Role-Based Selector Grid (Sunken Tray + 3D Pill Bevel Buttons) */}
                <div className="mb-4">
                  <div className="text-[11px] font-extrabold text-slate-800 dark:text-[#ccf8ff] mb-1.5 flex items-center justify-between">
                    <span>আপনার ভূমিকা (Role) নির্বাচন করে লগইন করুন</span>
                  </div>
                  <div
                    className={`p-2 rounded-2xl grid gap-2 bg-[#e8eff7] dark:bg-[#091429] border border-[#d3deec] dark:border-[#1c335c] shadow-[inset_2px_2px_6px_rgba(148,163,184,0.35),inset_-2px_-2px_5px_rgba(255,255,255,0.9)] dark:shadow-[inset_2px_2px_7px_rgba(2,6,23,0.85),inset_-1px_-1px_4px_rgba(59,102,171,0.18)] ${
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
                          className={`px-2.5 py-2 rounded-full text-[11px] transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                            isActive
                              ? 'vms-bevel-btn-active text-[#15803d] dark:text-white font-extrabold'
                              : 'vms-bevel-btn text-[#1e3a8a] dark:text-slate-200 font-bold'
                          }`}
                        >
                          <Icon
                            className={`w-3.5 h-3.5 shrink-0 ${
                              isActive
                                ? 'text-[#16a34a] dark:text-[#00e5ff]'
                                : 'text-[#1d4ed8] dark:text-[#5ceeff]'
                            }`}
                          />
                          <span className="truncate">{tab.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  {loginRoleGroup === 'supervisor' && (
                    <div className="mt-1.5 text-[10px] font-bold text-[#15803d] dark:text-[#22ff66]">
                      সুপারভাইজার লগইন: রোড বুকিং, ড্যাশবোর্ড ট্রিপ চার্ট ও নোটিশ দেখতে পারবেন।
                    </div>
                  )}
                  {loginRoleGroup === 'driver' && (
                    <div className="mt-1.5 text-[10px] font-bold text-[#1d4ed8] dark:text-[#5ceeff]">
                      ড্রাইভার লগইন: ড্যাশবোর্ডের ট্রিপ চার্ট, নোটিশ বোর্ড এবং ট্রিপ ও ফুয়েল (লিটার) ডাটাবেইজ দেখতে পারবেন।
                    </div>
                  )}
                  {loginRoleGroup === 'staff_manager' && (
                    <div className="mt-1.5 text-[10px] font-bold text-[#15803d] dark:text-[#22ff66]">
                      সমন্বয়ক, চেকার ও ফুয়েল ম্যানেজার এখান থেকে লগইন করুন।
                    </div>
                  )}
                  {loginRoleGroup === 'advisor' && (
                    <div className="mt-1.5 text-[10px] font-bold text-[#1d4ed8] dark:text-[#5ceeff]">
                      শেয়ারহোল্ডার / এ্যাডভাইজার: ভিউ, রোড বুকিং, প্রিন্ট ও পিডিএফ অ্যাক্সেস।
                    </div>
                  )}
                </div>

                {error && (
                  <div className="mb-4 p-2.5 bg-rose-50 dark:bg-rose-950/35 text-[#dc2626] dark:text-[#ff4d6d] rounded-2xl text-xs font-bold flex items-center gap-2 border border-[#dc2626]/40 dark:border-[#ff4d6d]/50">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-3.5">
                  <div>
                    <label className="block text-[11px] font-extrabold text-slate-800 dark:text-[#ccf8ff] mb-1">
                      {identifierLabel}
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#16a34a] dark:text-[#5ceeff]">
                        <UserIcon className="w-4 h-4" />
                      </div>
                      <input
                        type="text"
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder={identifierPlaceholder}
                        className="w-full pl-10 pr-4 py-2.5 bg-[#edf2f8] dark:bg-[#071124] border border-white/75 dark:border-[#1e355e] rounded-full text-xs text-slate-950 dark:text-slate-100 font-semibold font-mono shadow-[inset_3px_3px_7px_rgba(148,163,184,0.42),inset_-2px_-2px_5px_rgba(255,255,255,0.95)] dark:shadow-[inset_3px_3px_8px_rgba(2,6,23,0.90),inset_-1px_-1px_4px_rgba(59,102,171,0.18)] focus:bg-white dark:focus:bg-[#0a1730] focus:outline-none focus:ring-2 focus:ring-[#00d95f] dark:focus:ring-[#00e5ff] transition-all"
                        autoComplete="username"
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-extrabold text-slate-800 dark:text-[#ccf8ff] mb-1">
                      {secretLabel}
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#1d4ed8] dark:text-[#5ceeff]">
                        <KeyRound className="w-4 h-4" />
                      </div>
                      <input
                        type={showSecret ? 'text' : 'password'}
                        inputMode={showPinOnlyHint ? 'numeric' : 'text'}
                        value={secret}
                        onChange={(e) => setSecret(e.target.value)}
                        placeholder={secretPlaceholder}
                        className="w-full pl-10 pr-10 py-2.5 bg-[#edf2f8] dark:bg-[#071124] border border-white/75 dark:border-[#1e355e] rounded-full text-xs text-slate-950 dark:text-slate-100 font-bold font-mono shadow-[inset_3px_3px_7px_rgba(148,163,184,0.42),inset_-2px_-2px_5px_rgba(255,255,255,0.95)] dark:shadow-[inset_3px_3px_8px_rgba(2,6,23,0.90),inset_-1px_-1px_4px_rgba(59,102,171,0.18)] focus:bg-white dark:focus:bg-[#0a1730] focus:outline-none focus:ring-2 focus:ring-[#00d95f] dark:focus:ring-[#00e5ff] transition-all"
                        autoComplete="current-password"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowSecret((prev) => !prev)}
                        className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-500 dark:text-slate-300 hover:text-[#1d4ed8] dark:hover:text-[#5ceeff] cursor-pointer"
                        aria-label={showSecret ? 'লুকান' : 'দেখুন'}
                      >
                        {showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* Optional Company Code toggle on Global Portal for non-developer tabs */}
                  {!isCompanyPortal && loginRoleGroup !== 'system_developer' && (
                    <div>
                      <button
                        type="button"
                        onClick={() => setShowCompanyCodeField((v) => !v)}
                        className="text-[11px] font-bold text-[#1d4ed8] dark:text-[#5ceeff] hover:text-[#15803d] dark:hover:text-[#22ff66] flex items-center gap-1 cursor-pointer transition-colors"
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
                          className="mt-1.5 w-full px-4 py-2.5 bg-[#edf2f8] dark:bg-[#071124] border border-white/75 dark:border-[#1e355e] rounded-full text-xs text-slate-950 dark:text-slate-100 font-mono font-bold uppercase shadow-[inset_3px_3px_7px_rgba(148,163,184,0.42),inset_-2px_-2px_5px_rgba(255,255,255,0.95)] dark:shadow-[inset_3px_3px_8px_rgba(2,6,23,0.90)] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#00d95f] dark:focus:ring-[#00e5ff]"
                        />
                      )}
                    </div>
                  )}

                  {/* Pill 3D Bevel Cobalt Submit Button */}
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full min-h-[46px] mt-1.5 py-2.5 bg-gradient-to-b from-[#2563eb] via-[#1d4ed8] to-[#1e40af] dark:from-[#2a4475] dark:via-[#213761] dark:to-[#1b2f57] border border-[#1e40af] dark:border-[#496dad] text-white rounded-full text-xs sm:text-sm font-extrabold shadow-[inset_0_1.5px_0_rgba(255,255,255,0.35),0_5px_14px_rgba(29,78,216,0.35)] dark:shadow-[inset_0_1.5px_0_rgba(255,255,255,0.22),inset_0_-2px_0_rgba(2,6,23,0.65),0_2px_5px_rgba(2,6,23,0.45)] hover:brightness-105 active:translate-y-[1px] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {loading ? (
                      'যাচাই করা হচ্ছে...'
                    ) : (
                      <>
                        <span>
                          {portalCompany
                            ? `${portalCompany.name}-এ প্রবেশ করুন`
                            : 'নিরাপদ লগইন করুন'}
                        </span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </form>
              </>
            )}

            {/* Collapsible App Install Instructions inside Login Card */}
            <div className="mt-4 pt-3 border-t border-[#d3deec] dark:border-[#1c335c]">
              <button
                type="button"
                onClick={() => setInstallGuideOpen((v) => !v)}
                aria-expanded={installGuideOpen}
                className="w-full px-3.5 py-2.5 rounded-full bg-gradient-to-b from-white to-[#eef3f9] dark:from-[#213761] dark:to-[#132342] border border-[#cbd5e1] dark:border-[#35548d] shadow-[0_3px_8px_rgba(15,23,42,0.08),inset_0_1.5px_0_#ffffff] dark:shadow-[inset_0_2px_0_rgba(255,255,255,0.18),inset_0_-3px_0_rgba(2,6,23,0.78),0_3px_8px_rgba(2,6,23,0.55)] flex items-center justify-between gap-2 text-xs font-extrabold text-slate-900 dark:text-[#ccf8ff] cursor-pointer transition-all"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Smartphone className="w-4 h-4 text-[#16a34a] dark:text-[#22ff66] shrink-0" />
                  <span className="truncate">অ্যাপ ইনস্টল নির্দেশনা (Android, iPhone ও PC)</span>
                </span>
                {installGuideOpen ? (
                  <ChevronUp className="w-4 h-4 text-[#1d4ed8] dark:text-[#00e5ff] shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[#1d4ed8] dark:text-[#00e5ff] shrink-0" />
                )}
              </button>

              {installGuideOpen && (
                <div className="mt-2.5 p-3 rounded-2xl bg-[#e8eff7]/70 dark:bg-[#081329] border border-[#cbd5e1] dark:border-[#1e355e] space-y-2.5">
                  {/* Platform Switcher */}
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setInstallPlatformTab('android')}
                      className={`py-1.5 px-2 rounded-full text-[11px] flex items-center justify-center gap-1 cursor-pointer transition-all ${
                        installPlatformTab === 'android'
                          ? 'vms-bevel-btn-active text-[#15803d] dark:text-white font-extrabold'
                          : 'vms-bevel-btn text-slate-800 dark:text-slate-300 font-bold'
                      }`}
                    >
                      <Smartphone className="w-3.5 h-3.5 text-[#16a34a] dark:text-[#22ff66] shrink-0" />
                      <span>অ্যান্ড্রয়েড</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setInstallPlatformTab('ios')}
                      className={`py-1.5 px-2 rounded-full text-[11px] flex items-center justify-center gap-1 cursor-pointer transition-all ${
                        installPlatformTab === 'ios'
                          ? 'vms-bevel-btn-active text-[#15803d] dark:text-white font-extrabold'
                          : 'vms-bevel-btn text-slate-800 dark:text-slate-300 font-bold'
                      }`}
                    >
                      <Apple className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#5ceeff] shrink-0" />
                      <span>আইফোন</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setInstallPlatformTab('desktop')}
                      className={`py-1.5 px-2 rounded-full text-[11px] flex items-center justify-center gap-1 cursor-pointer transition-all ${
                        installPlatformTab === 'desktop'
                          ? 'vms-bevel-btn-active text-[#15803d] dark:text-white font-extrabold'
                          : 'vms-bevel-btn text-slate-800 dark:text-slate-300 font-bold'
                      }`}
                    >
                      <Laptop className="w-3.5 h-3.5 text-[#dc2626] dark:text-[#ff4d6d] shrink-0" />
                      <span>ল্যাপটপ/পিসি</span>
                    </button>
                  </div>

                  {isAppStandalone && (
                    <div className="p-2 rounded-xl border border-[#16a34a]/40 bg-[#f0fdf4] dark:bg-[#0d291c] text-[#15803d] dark:text-[#22ff66] text-[11px] font-bold flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>অ্যাপটি ইতিমধ্যেই আপনার ডিভাইসে ইনস্টল করা আছে।</span>
                    </div>
                  )}

                  {installPlatformTab === 'android' && (
                    <div className="space-y-2 text-[11px] text-slate-800 dark:text-slate-200 leading-relaxed">
                      <div className="font-extrabold text-[#15803d] dark:text-[#22ff66]">
                        Android মোবাইলে (Chrome ব্রাউজার) ইনস্টল করার নিয়ম:
                      </div>
                      <ol className="list-decimal list-inside space-y-1">
                        <li>মোবাইলের <strong>Google Chrome</strong> ব্রাউজারে এই পোর্টাল লিংকটি খুলুন।</li>
                        <li>স্ক্রিনের উপরের ডান কোণায় থাকা <strong>⋮ (তিন ডট)</strong> মেনুতে ট্যাপ করুন।</li>
                        <li>মেনু থেকে <strong>"Add to Home screen"</strong> অথবা <strong>"Install app"</strong> অপশনে চাপুন।</li>
                        <li>পপআপ এলে <strong>"Install"</strong> চাপলেই হোম স্ক্রিনে অ্যাপ আইকন চলে আসবে।</li>
                      </ol>
                      {deferredInstallPrompt && !isAppStandalone && (
                        <button
                          type="button"
                          onClick={handleDirectPwaInstall}
                          className="w-full py-2 rounded-full vms-seatplan-btn text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>এক ক্লিকে Android অ্যাপ ইনস্টল করুন</span>
                        </button>
                      )}
                    </div>
                  )}

                  {installPlatformTab === 'ios' && (
                    <div className="space-y-1.5 text-[11px] text-slate-800 dark:text-slate-200 leading-relaxed">
                      <div className="font-extrabold text-[#1d4ed8] dark:text-[#5ceeff]">
                        iPhone / iPad-এ (Safari ব্রাউজার) ইনস্টল করার নিয়ম:
                      </div>
                      <ol className="list-decimal list-inside space-y-1">
                        <li>আইফোনের মূল <strong>Safari</strong> ব্রাউজারে এই ওয়েব লিংকটি ওপেন করুন।</li>
                        <li>ব্রাউজারের নিচের মাঝখানে থাকা <strong>Share (□↑)</strong> আইকনে ট্যাপ করুন।</li>
                        <li>তালিকা থেকে নিচে স্ক্রল করে <strong>"Add to Home Screen"</strong> নির্বাচন করুন।</li>
                        <li>উপরের ডান কোণায় <strong>"Add"</strong> বোতামে ট্যাপ করলেই হোম স্ক্রিনে অ্যাপ যুক্ত হবে।</li>
                      </ol>
                    </div>
                  )}

                  {installPlatformTab === 'desktop' && (
                    <div className="space-y-2 text-[11px] text-slate-800 dark:text-slate-200 leading-relaxed">
                      <div className="font-extrabold text-[#dc2626] dark:text-[#ff4d6d]">
                        ল্যাপটপ বা ডেস্কটপ (Chrome / Edge) ইনস্টল করার নিয়ম:
                      </div>
                      <ol className="list-decimal list-inside space-y-1">
                        <li>কম্পিউটারের <strong>Google Chrome</strong> বা <strong>Microsoft Edge</strong> ব্রাউজারে পোর্টাল খুলুন।</li>
                        <li>অ্যাড্রেস বারের ডান পাশে থাকা <strong>Install (⊕ বা মনিটর+তীর)</strong> আইকনে ক্লিক করুন।</li>
                        <li>অথবা উপরের <strong>⋮</strong> মেনু → <strong>Cast, save, and share</strong> → <strong>Install page as app</strong> নির্বাচন করুন।</li>
                        <li><strong>"Install"</strong> ক্লিক করলেই ডেস্কটপ ও স্টার্ট মেনুতে অ্যাপ শর্টকাট তৈরি হয়ে যাবে।</li>
                      </ol>
                      {deferredInstallPrompt && !isAppStandalone && (
                        <button
                          type="button"
                          onClick={handleDirectPwaInstall}
                          className="w-full py-2 rounded-full vms-seatplan-btn text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>এখনই পিসিতে অ্যাপ ইনস্টল করুন</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Security Notice */}
        <div className="mt-3.5 text-center text-[11px] text-slate-600 dark:text-[#ccf8ff]/80 font-bold flex items-center justify-center gap-1.5">
          <Lock className="w-3.5 h-3.5 text-[#16a34a] dark:text-[#22ff66]" />
          <span>সার্ভার-সাইড এনক্রিপ্টেড পাসওয়ার্ড ও পিন ভেরিফিকেশন সচল</span>
        </div>
      </div>
    </div>
  );
};
