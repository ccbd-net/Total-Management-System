import React from 'react';
import {
  LayoutGrid,
  BarChart3,
  Armchair,
  CalendarDays,
  Database,
  Scale,
  Fuel,
  Navigation,
  NotebookPen,
  Building2,
  Settings,
  Clock,
  MessageSquare,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import type { NavTab } from './Sidebar.tsx';

interface MobileBottomNavProps {
  currentTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  unreadMessagesCount?: number;
}

interface BottomNavItem {
  id: NavTab;
  label: string;
  icon: React.ElementType;
  iconColorClass: string;
  glowClass: string;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  currentTab,
  onSelectTab,
  unreadMessagesCount = 0,
}) => {
  const { isSystemDeveloper, isAdvisor, isFuelManager, isSupervisor, isDriver } = useAuth();

  const items: BottomNavItem[] = (() => {
    if (isDriver) {
      return [
        {
          id: 'dashboard',
          label: 'ড্যাশবোর্ড',
          icon: BarChart3,
          iconColorClass: 'text-[#0091d5] dark:text-[#00f0ff]',
          glowClass: 'vms-glow-cyan',
        },
        {
          id: 'time_management',
          label: 'সময়সূচি',
          icon: Clock,
          iconColorClass: 'text-[#1d63ff] dark:text-[#2b95ff]',
          glowClass: 'vms-glow-blue',
        },
        {
          id: 'team_messaging',
          label: 'মেসেজ',
          icon: MessageSquare,
          iconColorClass: 'text-[#e11d48] dark:text-[#ff2e6a]',
          glowClass: 'vms-glow-rose',
        },
        {
          id: 'database',
          label: 'ডাটাবেইজ',
          icon: Database,
          iconColorClass: 'text-[#9333ea] dark:text-[#c875ff]',
          glowClass: 'vms-glow-violet',
        },
      ];
    }

    if (isSupervisor) {
      return [
        {
          id: 'dashboard',
          label: 'ড্যাশবোর্ড',
          icon: BarChart3,
          iconColorClass: 'text-[#0091d5] dark:text-[#00f0ff]',
          glowClass: 'vms-glow-cyan',
        },
        {
          id: 'switchboard',
          label: 'সুইচবোর্ড',
          icon: LayoutGrid,
          iconColorClass: 'text-[#0091d5] dark:text-[#00f0ff]',
          glowClass: 'vms-glow-cyan',
        },
        {
          id: 'road_booking',
          label: 'রোড বুকিং',
          icon: Navigation,
          iconColorClass: 'text-[#00a854] dark:text-[#00ff7f]',
          glowClass: 'vms-glow-emerald',
        },
        {
          id: 'team_messaging',
          label: 'মেসেজ',
          icon: MessageSquare,
          iconColorClass: 'text-[#e11d48] dark:text-[#ff2e6a]',
          glowClass: 'vms-glow-rose',
        },
      ];
    }

    if (isSystemDeveloper) {
      return [
        {
          id: 'dashboard',
          label: 'ড্যাশবোর্ড',
          icon: BarChart3,
          iconColorClass: 'text-[#0091d5] dark:text-[#00f0ff]',
          glowClass: 'vms-glow-cyan',
        },
        {
          id: 'company_admin',
          label: 'কোম্পানি',
          icon: Building2,
          iconColorClass: 'text-[#00a854] dark:text-[#00ff7f]',
          glowClass: 'vms-glow-emerald',
        },
        {
          id: 'admin_notes',
          label: 'নোটপ্যাড',
          icon: NotebookPen,
          iconColorClass: 'text-[#9333ea] dark:text-[#c875ff]',
          glowClass: 'vms-glow-violet',
        },
        {
          id: 'settings',
          label: 'সেটিংস',
          icon: Settings,
          iconColorClass: 'text-[#d97706] dark:text-[#ffd000]',
          glowClass: 'vms-glow-amber',
        },
      ];
    }

    if (isAdvisor) {
      return [
        {
          id: 'dashboard',
          label: 'ড্যাশবোর্ড',
          icon: BarChart3,
          iconColorClass: 'text-[#0091d5] dark:text-[#00f0ff]',
          glowClass: 'vms-glow-cyan',
        },
        {
          id: 'road_booking',
          label: 'রোড বুকিং',
          icon: Navigation,
          iconColorClass: 'text-[#00a854] dark:text-[#00ff7f]',
          glowClass: 'vms-glow-emerald',
        },
        {
          id: 'reconciliation',
          label: 'সমন্বয়',
          icon: Scale,
          iconColorClass: 'text-[#d97706] dark:text-[#ffd000]',
          glowClass: 'vms-glow-amber',
        },
        {
          id: 'database',
          label: 'ডাটাবেইজ',
          icon: Database,
          iconColorClass: 'text-[#9333ea] dark:text-[#c875ff]',
          glowClass: 'vms-glow-violet',
        },
      ];
    }

    if (isFuelManager) {
      return [
        {
          id: 'dashboard',
          label: 'ড্যাশবোর্ড',
          icon: BarChart3,
          iconColorClass: 'text-[#0091d5] dark:text-[#00f0ff]',
          glowClass: 'vms-glow-cyan',
        },
        {
          id: 'switchboard',
          label: 'সুইচবোর্ড',
          icon: LayoutGrid,
          iconColorClass: 'text-[#0091d5] dark:text-[#00f0ff]',
          glowClass: 'vms-glow-cyan',
        },
        {
          id: 'fuel_management',
          label: 'ফুয়েল লগ',
          icon: Fuel,
          iconColorClass: 'text-[#d97706] dark:text-[#ffd000]',
          glowClass: 'vms-glow-amber',
        },
        {
          id: 'database',
          label: 'ডাটাবেইজ',
          icon: Database,
          iconColorClass: 'text-[#9333ea] dark:text-[#c875ff]',
          glowClass: 'vms-glow-violet',
        },
      ];
    }

    return [
      {
        id: 'dashboard',
        label: 'ড্যাশবোর্ড',
        icon: BarChart3,
        iconColorClass: 'text-[#1d63ff] dark:text-[#2b95ff]',
        glowClass: 'vms-glow-blue',
      },
      {
        id: 'switchboard',
        label: 'সুইচবোর্ড',
        icon: LayoutGrid,
        iconColorClass: 'text-[#0091d5] dark:text-[#00f0ff]',
        glowClass: 'vms-glow-cyan',
      },
      {
        id: 'seat_booking',
        label: 'বুকিং',
        icon: Armchair,
        iconColorClass: 'text-[#00a854] dark:text-[#00ff7f]',
        glowClass: 'vms-glow-emerald',
      },
      {
        id: 'daily_schedules',
        label: 'ট্রিপ লগ',
        icon: CalendarDays,
        iconColorClass: 'text-[#9333ea] dark:text-[#c875ff]',
        glowClass: 'vms-glow-violet',
      },
    ];
  })();

  return (
    <nav
      aria-label="মোবাইল নিচের নেভিগেশন"
      className="lg:hidden shrink-0 z-30 vms-bevel-shell-bar border-t px-2 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))] print:hidden"
    >
      <div
        className={`grid gap-1.5 ${
          items.length === 1
            ? 'grid-cols-1'
            : items.length === 2
            ? 'grid-cols-2'
            : items.length === 3
            ? 'grid-cols-3'
            : 'grid-cols-4'
        }`}
      >
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = currentTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-[6px] transition-all cursor-pointer min-w-0 ${
                isActive
                  ? `vms-bevel-btn vms-bevel-btn-active ${item.glowClass} vms-glow-active`
                  : `vms-bevel-btn ${item.glowClass}`
              }`}
            >
              {item.id === 'team_messaging' && unreadMessagesCount > 0 && (
                <span className="absolute top-1 right-2 px-1 min-w-[16px] h-4 rounded-full bg-rose-600 text-white text-[9px] font-mono tabular-nums font-extrabold flex items-center justify-center">
                  {unreadMessagesCount > 99 ? '99+' : unreadMessagesCount}
                </span>
              )}
              <Icon className={`w-4 h-4 shrink-0 ${item.iconColorClass}`} />
              <span
                className={`text-[10.5px] leading-tight truncate max-w-full vms-neon-label ${
                  isActive ? 'font-extrabold' : 'font-bold'
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
