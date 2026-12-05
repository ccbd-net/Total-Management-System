import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { toBengaliDigits } from '../utils/formatters.ts';
import {
  Menu,
  Clock,
  ShieldAlert,
  Sun,
  Moon,
  Eye,
} from 'lucide-react';
import { useBrandLogoUrl } from '../utils/brandAssets.ts';

interface HeaderProps {
  onToggleMobileMenu: () => void;
  pageTitle: string;
  onOpenSettings?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  onToggleMobileMenu,
  pageTitle,
  onOpenSettings,
}) => {
  const brandLogoUrl = useBrandLogoUrl();
  const { user, isSystemDeveloper, isAdvisor, activeCompanyId, setActiveCompanyId } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const [dhakaTime, setDhakaTime] = useState<string>('');

  useEffect(() => {
    if (isSystemDeveloper && activeCompanyId) {
      setActiveCompanyId(null);
    }
  }, [isSystemDeveloper, activeCompanyId, setActiveCompanyId]);

  // Live Asia/Dhaka Clock
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      const options: Intl.DateTimeFormatOptions = {
        timeZone: 'Asia/Dhaka',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
      };
      const timeStr = now.toLocaleTimeString('en-US', options);
      setDhakaTime(toBengaliDigits(timeStr));
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  return (
    <>
      {user?.needsCredentialSetup && (
        <div className="bg-[#eff6ff] dark:bg-[#0f1d36] text-[#1e3a8a] dark:text-[#93c5fd] px-3 sm:px-4 py-1.5 text-[11px] font-bold flex flex-wrap items-center justify-between gap-2 border-b border-[#bfdbfe] dark:border-[#1e3358] w-full max-w-full">
          <div className="flex items-center gap-1.5 min-w-0">
            <ShieldAlert className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#38bdf8] shrink-0" />
            <span className="truncate">
              নিরাপত্তা সতর্কতা: শুধু পিন ব্যবহার ঝুঁকিপূর্ণ — আপনার নিজস্ব ইমেইল, লগইন আইডি ও ইচ্ছেমতো পাসওয়ার্ড সেট করুন।
            </span>
          </div>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="px-2.5 py-0.5 bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded text-[11px] font-bold transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            >
              ইমেইল ও পাসওয়ার্ড সেট করুন
            </button>
          )}
        </div>
      )}
      <header className="vms-bevel-shell-bar border-b w-full max-w-full">
        <div className="px-2.5 sm:px-3.5 py-1.5 flex items-center justify-between gap-2">
          {/* Left: Mobile hamburger & Brand / Page Title */}
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={onToggleMobileMenu}
              className="lg:hidden min-h-[34px] min-w-[34px] flex items-center justify-center rounded-xl text-[#15803d] dark:text-[#5ceeff] vms-bevel-btn transition-all cursor-pointer shrink-0"
              aria-label="মেনু খুলুন"
            >
              <Menu className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2 min-w-0">
              <img
                src={user?.company?.logoUrl || brandLogoUrl}
                alt={user?.company?.name || 'Vehicles Management System'}
                className="w-7 h-7 rounded-lg object-cover border border-[#1e40af]/40 dark:border-[#00e5ff]/45 bg-[#1d4ed8] shadow-2xs shrink-0"
              />
              <div className="min-w-0">
                <h1 className="text-xs sm:text-sm font-extrabold text-slate-950 dark:text-white leading-tight truncate">
                  {pageTitle}
                </h1>
                <div className="text-[9.5px] font-bold truncate">
                  {user?.company?.name ? (
                    <>
                      <span className="text-[#dc2626] dark:text-[#ff4d6d]">{user.company.name}</span>
                      <span className="text-slate-400 dark:text-slate-500"> · </span>
                    </>
                  ) : null}
                  <span className="text-[#15803d] dark:text-[#22ff66]">এক অ্যাপে </span>
                  <span className="text-[#1d4ed8] dark:text-[#5ceeff]">পুরো পরিবহন</span>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Advisor View Badge, Dhaka Clock, Assigned Counter, Theme Toggle */}
          <div className="flex items-center gap-1.5 shrink-0 max-w-full">
            {isAdvisor && (
              <div className="hidden md:flex items-center gap-1 px-2 py-1 vms-bevel-btn rounded-lg text-[10px] font-bold text-[#1e3a8a] dark:text-[#5ceeff]">
                <Eye className="w-3 h-3 shrink-0" />
                <span>ভিউ-ওনলি (এ্যাডভাইজার)</span>
              </div>
            )}

            {/* Asia/Dhaka Live Clock */}
            <div className="hidden xl:flex items-center gap-1 px-2 py-1 vms-bevel-btn rounded-lg text-[10.5px] font-bold text-slate-800 dark:text-slate-100 tabular-nums">
              <Clock className="w-3 h-3 text-[#15803d] dark:text-[#22ff66]" />
              <span>ঢাকা: {dhakaTime}</span>
            </div>

            {/* Current Counter Badge with Seat Color */}
            {user?.counterName && (
              <div className="hidden sm:flex items-center gap-1.5 px-2 py-1 vms-bevel-btn rounded-lg text-[10.5px] font-bold text-slate-900 dark:text-slate-100">
                <span
                  className="w-2.5 h-2.5 rounded-full shadow-2xs ring-1 ring-black/15 shrink-0"
                  style={{ backgroundColor: user.counterColor || '#1d4ed8' }}
                  title={`সিট কালার: ${user.counterColor}`}
                />
                <span className="truncate max-w-[130px]">{user.counterName}</span>
                <span className="text-[10px] text-[#1d4ed8] dark:text-[#5ceeff] font-mono">
                  ({user.counterCode})
                </span>
              </div>
            )}

            {/* Light / Dark Mode Toggle Button (Data Code Account Pro style) */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'লাইট মোড চালু করুন' : 'ডার্ক মোড চালু করুন'}
              title={isDark ? 'লাইট মোড' : 'ডার্ক মোড'}
              className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-xl vms-bevel-btn transition-all cursor-pointer shrink-0"
            >
              {isDark ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-[#4338ca]" />
              )}
            </button>
          </div>
        </div>
      </header>
    </>
  );
};
