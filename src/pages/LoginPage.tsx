import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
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
} from 'lucide-react';
import { PWAInstallBanner } from '../components/PWAInstallBanner.tsx';
import { useBrandLogoUrl, setManifestCompanyPortal } from '../utils/brandAssets.ts';

type LoginRoleGroup = 'counter_operator' | 'staff_manager' | 'managers' | 'system_developer';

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
  const { login, loginWithGoogle } = useAuth();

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
  const [googleLoading, setGoogleLoading] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    if (!portalSlug) {
      setPortalCompany(null);
      setPortalError('');
      setPortalLoading(false);
      setManifestCompanyPortal(null);
      return;
    }

    setPortalLoading(true);
    setPortalError('');
    api
      .getCompanyPortal(portalSlug)
      .then((res) => {
        if (!active) return;
        setPortalCompany(res.company);
        setManifestCompanyPortal(res.company.slug || portalSlug);
        setLoginRoleGroup((prev) => (prev === 'system_developer' ? 'counter_operator' : prev));
      })
      .catch((err: any) => {
        if (!active) return;
        setPortalCompany(null);
        setPortalError(err?.message || 'এই কোম্পানির লগইন পোর্টাল খুঁজে পাওয়া যায়নি।');
        setManifestCompanyPortal(null);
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
    setManifestCompanyPortal(null);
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
    { key: 'staff_manager', label: 'ফুয়েল/চেকার', icon: Briefcase },
    { key: 'managers', label: 'ম্যানেজার (১/২/৩)', icon: ShieldCheck },
    { key: 'system_developer', label: 'ডেভেলপার', icon: Code2, hideOnPortal: true },
  ];

  const visibleRoleTabs = roleTabs.filter((t) => !(isCompanyPortal && t.hideOnPortal));

  const identifierLabel =
    loginRoleGroup === 'counter_operator'
      ? 'কাউন্টার লগইন আইডি বা ইমেইল'
      : loginRoleGroup === 'system_developer'
      ? 'ডেভেলপার ইমেইল অথবা লগইন আইডি'
      : 'ইমেইল বা লগইন আইডি (Email / Login ID)';

  const identifierPlaceholder =
    loginRoleGroup === 'counter_operator'
      ? 'যেমন: counter01 বা ইমেইল'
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

  const handleGoogleLogin = async () => {
    setError('');
    setGoogleLoading(true);
    try {
      await loginWithGoogle({
        companySlug: portalCompany?.slug || undefined,
        companyCode: !isCompanyPortal && companyCode.trim() ? companyCode.trim().toUpperCase() : undefined,
      });
    } catch (err: any) {
      if (err?.code === 'auth/popup-closed-by-user') {
        return;
      }
      if (!isCompanyPortal && String(err?.message || '').includes('কোম্পানি কোড')) {
        setShowCompanyCodeField(true);
      }
      setError(err?.message || 'Google দিয়ে লগইন সম্পন্ন করা যায়নি।');
    } finally {
      setGoogleLoading(false);
    }
  };

  const activeLogo = portalCompany?.logoUrl || brandLogoUrl;
  const headerTitle = portalCompany?.name || 'Vehicles Management System';
  const headerSubtitle = portalCompany
    ? portalCompany.loginConfig?.customHeadline ||
      `${portalCompany.address ? portalCompany.address + ' · ' : ''}অফিশিয়াল টিকেটিং ও ফ্লিট পোর্টাল`
    : 'স্মার্ট বাস ও কাউন্টার টিকেটিং ম্যানেজমেন্ট · Data&Code';

  return (
    <div className="min-h-[100dvh] bg-[#f8fafc] text-slate-900 flex flex-col justify-between">
      <PWAInstallBanner />

      <div className="w-full max-w-md mx-auto my-auto p-3 sm:p-4">
        <div className="bg-white rounded-2xl shadow-lg border border-slate-200 overflow-hidden">
          <div className="h-1.5 w-full bg-[#1d4ed8]" />

          {/* Brand / Company Portal Header */}
          <div className="px-5 pt-5 pb-4 bg-[#eff6ff] border-b border-[#bfdbfe] text-center">
            <img
              src={activeLogo}
              alt={headerTitle}
              className="w-16 h-16 rounded-2xl object-cover shadow-sm border border-[#1e40af] mx-auto mb-2.5 bg-[#1d4ed8]"
            />
            <h1 className="text-lg font-black text-slate-950 tracking-tight">
              {headerTitle}
            </h1>
            <p className="text-xs font-bold text-[#1d4ed8] mt-0.5">
              {headerSubtitle}
            </p>
            {portalCompany?.phone && (
              <div className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-white border border-[#bfdbfe] text-[11px] font-bold text-[#1e3a8a] font-mono">
                <Building2 className="w-3 h-3 text-[#1d4ed8]" />
                <span>হটলাইন: {portalCompany.phone}</span>
              </div>
            )}
          </div>

          <div className="p-5 sm:p-6">
            {portalLoading ? (
              <div className="py-8 text-center space-y-2">
                <div className="w-6 h-6 border-2 border-[#1d4ed8] border-t-transparent rounded-full animate-spin mx-auto" />
                <div className="text-xs font-bold text-slate-700">কোম্পানি লগইন পোর্টাল লোড হচ্ছে...</div>
              </div>
            ) : portalError ? (
              <div className="space-y-4 py-2 text-center">
                <div className="p-3 bg-[#eff6ff] text-[#1e3a8a] rounded-xl text-xs font-semibold flex items-center justify-center gap-2 border border-[#1d4ed8]">
                  <ShieldAlert className="w-4 h-4 shrink-0 text-[#1d4ed8]" />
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
                  <div className="mb-3.5 p-2.5 bg-[#eff6ff] border border-[#bfdbfe] rounded-xl text-[11px] font-semibold text-[#1e3a8a] flex items-start gap-2">
                    <Megaphone className="w-4 h-4 text-[#1d4ed8] shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{portalCompany.loginConfig.customNotice}</span>
                  </div>
                )}

                {/* Role-Based Login Selector Tabs */}
                <div className="mb-4">
                  <div className="text-[11px] font-bold text-slate-700 mb-1.5">
                    আপনার ভূমিকা (Role) নির্বাচন করে লগইন করুন
                  </div>
                  <div
                    className={`bg-[#1e3a8a] p-1 rounded-xl border border-[#1e40af] grid gap-1 ${
                      visibleRoleTabs.length === 4 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'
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
                              ? 'bg-white/15 text-white border border-white/25 shadow-2xs'
                              : 'text-[#dbeafe] hover:bg-white/10 border border-transparent'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{tab.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {error && (
                  <div className="mb-4 p-2.5 bg-[#eff6ff] text-[#1e3a8a] rounded-xl text-xs font-semibold flex items-center gap-2 border border-[#1d4ed8]">
                    <ShieldAlert className="w-4 h-4 shrink-0 text-[#1d4ed8]" />
                    <span>{error}</span>
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-3.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-800 mb-1">
                      {identifierLabel}
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#1d4ed8]">
                        <UserIcon className="w-4 h-4" />
                      </div>
                      <input
                        type="text"
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder={identifierPlaceholder}
                        className="w-full pl-9 pr-3 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-950 font-semibold focus:outline-none focus:ring-2 focus:ring-[#1d4ed8] focus:bg-white transition-all font-mono"
                        autoComplete="username"
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-800 mb-1">
                      {secretLabel}
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#1d4ed8]">
                        <KeyRound className="w-4 h-4" />
                      </div>
                      <input
                        type={showSecret ? 'text' : 'password'}
                        inputMode={showPinOnlyHint ? 'numeric' : 'text'}
                        value={secret}
                        onChange={(e) => setSecret(e.target.value)}
                        placeholder={secretPlaceholder}
                        className="w-full pl-9 pr-10 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-950 font-bold font-mono focus:outline-none focus:ring-2 focus:ring-[#1d4ed8] focus:bg-white transition-all"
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
                        className="text-[11px] font-bold text-[#1d4ed8] hover:text-[#1e3a8a] flex items-center gap-1 cursor-pointer"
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
                          className="mt-1.5 w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-950 font-mono font-bold uppercase focus:outline-none focus:ring-2 focus:ring-[#1d4ed8] focus:bg-white"
                        />
                      )}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={loading || googleLoading}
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

                <div className="mt-3">
                  <div className="relative flex py-1.5 items-center">
                    <div className="flex-grow border-t border-slate-200" />
                    <span className="shrink mx-2.5 text-[10px] font-bold text-slate-400">অথবা</span>
                    <div className="flex-grow border-t border-slate-200" />
                  </div>
                  <button
                    type="button"
                    disabled={loading || googleLoading}
                    onClick={handleGoogleLogin}
                    className="w-full min-h-[42px] py-2 bg-white hover:bg-[#f8fafc] text-slate-800 border border-slate-300 rounded-xl text-xs font-bold shadow-2xs transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                      />
                    </svg>
                    <span>
                      {googleLoading ? 'Google যাচাই হচ্ছে...' : 'Google অ্যাকাউন্ট দিয়ে লগইন'}
                    </span>
                  </button>
                </div>

                {isCompanyPortal && (
                  <div className="mt-4 pt-3 border-t border-slate-200 text-center">
                    <button
                      type="button"
                      onClick={handleReturnToGlobalPortal}
                      className="text-[11px] font-bold text-slate-600 hover:text-[#1d4ed8] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Globe className="w-3.5 h-3.5" />
                      <span>মূল সিস্টেম পোর্টালে পরিবর্তন করুন</span>
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Security Notice */}
        <div className="mt-3 text-center text-[11px] text-slate-700 font-medium flex items-center justify-center gap-1.5">
          <Lock className="w-3.5 h-3.5 text-[#1d4ed8]" />
          <span>সার্ভার-সাইড এনক্রিপ্টেড পাসওয়ার্ড ও পিন ভেরিফিকেশন সচল</span>
        </div>
      </div>
    </div>
  );
};
