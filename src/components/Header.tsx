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
        <div className="bg-[#eff6ff] dark:bg-[#0b1424] text-[#1e3a8a] dark:text-[#38bdf8] px-3 sm:px-4 py-1.5 text-[11px] font-bold flex flex-wrap items-center justify-between gap-2 border-b border-[#bfdbfe] dark:border-[#1a2b48] w-full max-w-full">
          <div className="flex items-center gap-1.5 min-w-0">
            <ShieldAlert className="w-3.5 h-3.5 text-[#2563eb] dark:text-[#00e5ff] shrink-0" />
            <span className="truncate">
              নিরাপত্তা সতর্কতা: শুধু পিন ব্যবহার ঝুঁকিপূর্ণ — আপনার নিজস্ব ইমেইল, লগইন আইডি ও ইচ্ছেমতো পাসওয়ার্ড সেট করুন।
            </span>
          </div>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="px-2.5 py-0.5 vms-bevel-btn vms-glow-blue rounded-[6px] text-[11px] font-bold transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            >
              <span className="vms-neon-label">ইমেইল ও পাসওয়ার্ড সেট করুন</span>
            </button>
          )}
        </div>
      )}
      <header className="vms-bevel-shell-bar border-b w-full max-w-full">
        <div className="px-2.5 sm:px-3.5 py-1.5 flex items-center justify-between gap-2">
          {/* Left: Beveled Mobile Menu Button + Square Logo + Title */}
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={onToggleMobileMenu}
              className="lg:hidden min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[6px] text-slate-800 dark:text-white vms-bevel-btn vms-glow-blue transition-all cursor-pointer shrink-0"
              aria-label="মেনু খুলুন"
            >
              <Menu className="w-4 h-4 text-[#1d63ff] dark:text-[#2b95ff]" />
            </button>

            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-[8px] p-0.5 vms-bevel-card flex items-center justify-center shrink-0">
                <img
                  src={user?.company?.logoUrl || brandLogoUrl}
                  alt={user?.company?.name || 'Transport Organization Management System'}
                  className="w-full h-full rounded-[6px] object-cover bg-white dark:bg-[#0b1424]"
                />
              </div>
              <div className="min-w-0">
                <h1 className="text-xs sm:text-sm font-extrabold text-slate-950 dark:text-white leading-tight truncate">
                  {pageTitle}
                </h1>
                <div className="text-[10px] font-bold truncate">
                  {user?.company?.name ? (
                    <>
                      <span className="text-[#1d63ff] dark:text-[#389bff]">{user.company.name}</span>
                      <span className="text-slate-400 dark:text-slate-500"> · </span>
                    </>
                  ) : null}
                  <span className="text-[#00a854] dark:text-[#00ff7f]">এক অ্যাপে পুরো পরিবহন</span>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Advisor View Badge, Dhaka Clock, Assigned Counter, Theme Toggle */}
          <div className="flex items-center gap-1.5 shrink-0 max-w-full">
            {isAdvisor && (
              <div className="hidden md:flex items-center gap-1 px-2 py-1 vms-info-chip rounded-[6px] text-[10px] font-bold">
                <Eye className="w-3 h-3 text-[#9333ea] dark:text-[#c875ff] shrink-0" />
                <span>ভিউ-ওনলি (পরিচালক)</span>
              </div>
            )}

            <div className="hidden xl:flex items-center gap-1 px-2.5 py-1 vms-info-chip rounded-[6px] text-[10.5px] font-bold tabular-nums">
              <Clock className="w-3 h-3 text-[#00a854] dark:text-[#00ff7f]" />
              <span>ঢাকা: {dhakaTime}</span>
            </div>

            {user?.counterName && (
              <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 vms-info-chip rounded-[6px] text-[10.5px] font-bold">
                <span
                  className="w-2.5 h-2.5 rounded-full shadow-2xs ring-1 ring-black/15 shrink-0"
                  style={{ backgroundColor: user.counterColor || '#2b95ff' }}
                  title={`সিট কালার: ${user.counterColor}`}
                />
                <span className="truncate max-w-[130px]">{user.counterName}</span>
                <span className="text-[10px] font-mono">
                  ({user.counterCode})
                </span>
              </div>
            )}

            {/* Light / Dark Mode Toggle Button */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'লাইট মোড চালু করুন' : 'ডার্ক মোড চালু করুন'}
              title={isDark ? 'লাইট মোড' : 'ডার্ক মোড'}
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[6px] vms-bevel-btn vms-glow-amber transition-all cursor-pointer shrink-0"
            >
              {isDark ? (
                <Sun className="w-4 h-4 text-[#ffd000]" />
              ) : (
                <Moon className="w-4 h-4 text-[#d97706]" />
              )}
            </button>
          </div>
        </div>
      </header>
    </>
  );
};
