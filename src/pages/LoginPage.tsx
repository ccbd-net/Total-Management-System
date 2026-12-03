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
} from 'lucide-react';
import { PWAInstallBanner } from '../components/PWAInstallBanner.tsx';
import { useBrandLogoUrl, setCompanyPortalBrand } from '../utils/brandAssets.ts';

type LoginRoleGroup =
  | 'counter_operator'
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
    { key: 'staff_manager', label: 'সমন্বয়ক/স্টাফ', icon: Briefcase },
    { key: 'advisor', label: 'এ্যাডভাইজার', icon: Eye },
    { key: 'managers', label: 'ম্যানেজার (১/২/৩)', icon: ShieldCheck },
    { key: 'system_developer', label: 'ডেভেলপার', icon: Code2, hideOnPortal: true },
  ];

  const visibleRoleTabs = roleTabs.filter((t) => !(isCompanyPortal && t.hideOnPortal));

  const identifierLabel =
    loginRoleGroup === 'counter_operator'
      ? 'কাউন্টার লগইন আইডি বা ইমেইল'
      : loginRoleGroup === 'advisor'
      ? 'এ্যাডভাইজার (শেয়ারহোল্ডার) লগইন আইডি বা ইমেইল'
      : loginRoleGroup === 'system_developer'
      ? 'ডেভেলপার ইমেইল অথবা লগইন আইডি'
      : 'ইমেইল বা লগইন আইডি (Email / Login ID)';

  const identifierPlaceholder =
    loginRoleGroup === 'counter_operator'
      ? 'যেমন: counter01 বা ইমেইল'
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
  const headerTitle = portalCompany?.name || 'Vehicles Management System';
  const headerSubtitle = portalCompany
    ? portalCompany.loginConfig?.customHeadline ||
      `${portalCompany.address ? portalCompany.address + ' · ' : ''}অফিশিয়াল টিকেটিং ও ফ্লিট পোর্টাল`
    : 'স্মার্ট বাস ও কাউন্টার টিকেটিং ম্যানেজমেন্ট · Data&Code';

  return (
    <div className="min-h-[100dvh] bg-[#f8fafc] dark:bg-[#060d1b] text-slate-900 dark:text-slate-100 flex flex-col justify-between">
      <PWAInstallBanner />

      <div className="w-full max-w-md mx-auto my-auto p-3 sm:p-4">
        <div className="vms-bevel-card rounded-2xl overflow-hidden relative">
          <div className="h-1.5 w-full bg-[#1d4ed8]" />

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'লাইট মোড' : 'ডার্ক মোড'}
            className="absolute top-3.5 right-3.5 w-9 h-9 rounded-xl vms-bevel-btn flex items-center justify-center cursor-pointer transition-all"
          >
            {isDark ? (
              <Sun className="w-4 h-4 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4 text-[#4338ca]" />
            )}
          </button>

          {/* Brand / Company Portal Header */}
          <div className="px-5 pt-5 pb-4 vms-bevel-header text-center">
            <img
              src={activeLogo}
              alt={headerTitle}
              className="w-16 h-16 rounded-2xl object-cover shadow-sm border border-[#1e40af]/60 dark:border-[#38bdf8]/40 mx-auto mb-2.5 bg-[#1d4ed8]"
            />
            <h1 className="text-lg font-black text-slate-950 dark:text-white tracking-tight">
              {headerTitle}
            </h1>
            <p className="text-xs font-bold text-[#1d4ed8] dark:text-[#38bdf8] mt-0.5">
              {headerSubtitle}
            </p>
            {portalCompany?.phone && (
              <div className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md vms-bevel-btn text-[11px] font-bold text-[#1e3a8a] dark:text-[#93c5fd] font-mono">
                <Building2 className="w-3 h-3 text-[#1d4ed8] dark:text-[#38bdf8]" />
                <span>হটলাইন: {portalCompany.phone}</span>
              </div>
            )}
          </div>

          <div className="p-5 sm:p-6">
            {portalLoading ? (
              <div className="py-8 text-center space-y-2">
                <div className="w-6 h-6 border-2 border-[#1d4ed8] dark:border-[#38bdf8] border-t-transparent rounded-full animate-spin mx-auto" />
                <div className="text-xs font-bold text-slate-700 dark:text-slate-300">কোম্পানি লগইন পোর্টাল লোড হচ্ছে...</div>
              </div>
            ) : portalError ? (
              <div className="space-y-4 py-2 text-center">
                <div className="p-3 bg-[#eff6ff] dark:bg-[#0b162c] text-[#1e3a8a] dark:text-rose-300 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 border border-[#1d4ed8]">
                  <ShieldAlert className="w-4 h-4 shrink-0 text-[#1d4ed8] dark:text-rose-400" />
                  <span>{portalError}</span>
                </div>
                <button
                  type="button"
                  onClick={handleReturnToGlobalPortal}
                  className="w-full min-h-[44px] py-2.5 bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Globe className="w-4 h-4" />
                  <span>মূল সিস্টেম লগইন পোর্টালে ফিরে যান</span>
                </button>
              </div>
            ) : (
              <>
                {portalCompany?.loginConfig?.customNotice && (
                  <div className="mb-3.5 p-2.5 bg-[#eff6ff] dark:bg-[#0b162c] border border-[#bfdbfe] dark:border-[#1e3358] rounded-xl text-[11px] font-semibold text-[#1e3a8a] dark:text-[#93c5fd] flex items-start gap-2">
                    <Megaphone className="w-4 h-4 text-[#1d4ed8] dark:text-[#38bdf8] shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{portalCompany.loginConfig.customNotice}</span>
                  </div>
                )}

                {/* Role-Based Login Selector Tabs */}
                <div className="mb-4">
                  <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    আপনার ভূমিকা (Role) নির্বাচন করে লগইন করুন
                  </div>
                  <div
                    className={`vms-bevel-card p-1.5 rounded-xl grid gap-1.5 ${
                      visibleRoleTabs.length >= 4 ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-3'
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
                          className={`px-2 py-2 rounded-lg text-[11px] font-bold transition-all flex items-center justify-center gap-1 cursor-pointer ${
                            isActive
                              ? 'vms-bevel-btn-active text-[#0369a1] dark:text-white'
                              : 'vms-bevel-btn text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-[#0284c7] dark:text-[#38bdf8]' : 'text-[#1d4ed8] dark:text-[#38bdf8]'}`} />
                          <span className="truncate">{tab.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  {loginRoleGroup === 'staff_manager' && (
                    <div className="mt-1.5 text-[10px] font-semibold text-[#1d4ed8] dark:text-[#38bdf8]">
                      সমন্বয়ক, চেকার ও ফুয়েল ম্যানেজার এখান থেকে লগইন করুন।
                    </div>
                  )}
                  {loginRoleGroup === 'advisor' && (
                    <div className="mt-1.5 text-[10px] font-semibold text-[#0284c7] dark:text-[#38bdf8]">
                      শেয়ারহোল্ডার / এ্যাডভাইজার ভিউ-ওনলি, প্রিন্ট ও পিডিএফ অ্যাক্সেস।
                    </div>
                  )}
                </div>

                {error && (
                  <div className="mb-4 p-2.5 bg-[#eff6ff] dark:bg-rose-950/30 text-[#1e3a8a] dark:text-rose-300 rounded-xl text-xs font-semibold flex items-center gap-2 border border-[#1d4ed8] dark:border-rose-500/40">
                    <ShieldAlert className="w-4 h-4 shrink-0 text-[#1d4ed8] dark:text-rose-400" />
                    <span>{error}</span>
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-3.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-800 dark:text-slate-200 mb-1">
                      {identifierLabel}
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#1d4ed8] dark:text-[#38bdf8]">
                        <UserIcon className="w-4 h-4" />
                      </div>
                      <input
                        type="text"
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder={identifierPlaceholder}
                        className="w-full pl-9 pr-3 py-2.5 bg-[#f8fafc] dark:bg-[#0b162c] border border-slate-200 dark:border-[#1e3358] rounded-xl text-xs text-slate-950 dark:text-slate-100 font-semibold focus:outline-none focus:ring-2 focus:ring-[#1d4ed8] transition-all font-mono"
                        autoComplete="username"
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-800 dark:text-slate-200 mb-1">
                      {secretLabel}
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#1d4ed8] dark:text-[#38bdf8]">
                        <KeyRound className="w-4 h-4" />
                      </div>
                      <input
                        type={showSecret ? 'text' : 'password'}
                        inputMode={showPinOnlyHint ? 'numeric' : 'text'}
                        value={secret}
                        onChange={(e) => setSecret(e.target.value)}
                        placeholder={secretPlaceholder}
                        className="w-full pl-9 pr-10 py-2.5 bg-[#f8fafc] dark:bg-[#0b162c] border border-slate-200 dark:border-[#1e3358] rounded-xl text-xs text-slate-950 dark:text-slate-100 font-bold font-mono focus:outline-none focus:ring-2 focus:ring-[#1d4ed8] transition-all"
                        autoComplete="current-password"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowSecret((prev) => !prev)}
                        className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 hover:text-[#1d4ed8] cursor-pointer"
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
                        className="text-[11px] font-bold text-[#1d4ed8] dark:text-[#38bdf8] hover:text-[#1e3a8a] flex items-center gap-1 cursor-pointer"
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
                          className="mt-1.5 w-full px-3 py-2 bg-[#f8fafc] dark:bg-[#0b162c] border border-slate-200 dark:border-[#1e3358] rounded-xl text-xs text-slate-950 dark:text-slate-100 font-mono font-bold uppercase focus:outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                        />
                      )}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full min-h-[44px] mt-1 py-2.5 bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-xl text-xs sm:text-sm font-bold shadow-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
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
          </div>
        </div>

        {/* Security Notice */}
        <div className="mt-3 text-center text-[11px] text-slate-700 dark:text-slate-400 font-medium flex items-center justify-center gap-1.5">
          <Lock className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#38bdf8]" />
          <span>সার্ভার-সাইড এনক্রিপ্টেড পাসওয়ার্ড ও পিন ভেরিফিকেশন সচল</span>
        </div>
      </div>
    </div>
  );
};
