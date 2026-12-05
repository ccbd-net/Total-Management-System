import React from 'react';
import {
  LayoutGrid,
  BarChart3,
  Armchair,
  CalendarDays,
  Database,
  Scale,
  Fuel,
  Building2,
  Settings,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import type { NavTab } from './Sidebar.tsx';

interface MobileBottomNavProps {
  currentTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
}

interface BottomNavItem {
  id: NavTab;
  label: string;
  icon: React.ElementType;
  iconColorClass: string;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  currentTab,
  onSelectTab,
}) => {
  const { isSystemDeveloper, isAdvisor, isFuelManager } = useAuth();

  const items: BottomNavItem[] = (() => {
    if (isSystemDeveloper) {
      return [
        {
          id: 'dashboard',
          label: 'ড্যাশবোর্ড',
          icon: BarChart3,
          iconColorClass: 'text-[#0ea5e9] dark:text-[#00f0ff]',
        },
        {
          id: 'switchboard',
          label: 'সুইচবোর্ড',
          icon: LayoutGrid,
          iconColorClass: 'text-emerald-600 dark:text-[#00ff88]',
        },
        {
          id: 'company_admin',
          label: 'কোম্পানি',
          icon: Building2,
          iconColorClass: 'text-violet-600 dark:text-[#c084fc]',
        },
        {
          id: 'settings',
          label: 'সেটিংস',
          icon: Settings,
          iconColorClass: 'text-amber-600 dark:text-[#ff9f1c]',
        },
      ];
    }

    if (isAdvisor) {
      return [
        {
          id: 'dashboard',
          label: 'ড্যাশবোর্ড',
          icon: BarChart3,
          iconColorClass: 'text-[#0ea5e9] dark:text-[#00f0ff]',
        },
        {
          id: 'switchboard',
          label: 'সুইচবোর্ড',
          icon: LayoutGrid,
          iconColorClass: 'text-emerald-600 dark:text-[#00ff88]',
        },
        {
          id: 'reconciliation',
          label: 'সমন্বয়',
          icon: Scale,
          iconColorClass: 'text-amber-600 dark:text-[#ff9f1c]',
        },
        {
          id: 'database',
          label: 'ডাটাবেইজ',
          icon: Database,
          iconColorClass: 'text-violet-600 dark:text-[#c084fc]',
        },
      ];
    }

    if (isFuelManager) {
      return [
        {
          id: 'dashboard',
          label: 'ড্যাশবোর্ড',
          icon: BarChart3,
          iconColorClass: 'text-[#0ea5e9] dark:text-[#00f0ff]',
        },
        {
          id: 'switchboard',
          label: 'সুইচবোর্ড',
          icon: LayoutGrid,
          iconColorClass: 'text-emerald-600 dark:text-[#00ff88]',
        },
        {
          id: 'fuel_management',
          label: 'ফুয়েল লগ',
          icon: Fuel,
          iconColorClass: 'text-amber-600 dark:text-[#ff9f1c]',
        },
        {
          id: 'database',
          label: 'ডাটাবেইজ',
          icon: Database,
          iconColorClass: 'text-violet-600 dark:text-[#c084fc]',
        },
      ];
    }

    return [
      {
        id: 'dashboard',
        label: 'ড্যাশবোর্ড',
        icon: BarChart3,
        iconColorClass: 'text-[#0ea5e9] dark:text-[#00f0ff]',
      },
      {
        id: 'switchboard',
        label: 'সুইচবোর্ড',
        icon: LayoutGrid,
        iconColorClass: 'text-emerald-600 dark:text-[#00ff88]',
      },
      {
        id: 'seat_booking',
        label: 'বুকিং',
        icon: Armchair,
        iconColorClass: 'text-amber-600 dark:text-[#ff9f1c]',
      },
      {
        id: 'daily_schedules',
        label: 'ট্রিপ লগ',
        icon: CalendarDays,
        iconColorClass: 'text-violet-600 dark:text-[#c084fc]',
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
          items.length === 3 ? 'grid-cols-3' : 'grid-cols-4'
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
              className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-xl transition-all cursor-pointer min-w-0 ${
                isActive ? 'vms-bevel-btn-active' : 'vms-bevel-btn'
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 ${
                  isActive ? 'text-[#16a34a] dark:text-[#00e5ff]' : item.iconColorClass
                }`}
              />
              <span
                className={`text-[10.5px] leading-tight truncate max-w-full ${
                  isActive
                    ? 'font-extrabold text-[#15803d] dark:text-white'
                    : 'font-bold text-slate-700 dark:text-slate-300'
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
