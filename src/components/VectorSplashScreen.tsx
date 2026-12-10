import React, { useState } from 'react';

interface VectorSplashScreenProps {
  logoUrl: string;
  title?: string;
  subtitle?: string;
}

export const VectorSplashScreen: React.FC<VectorSplashScreenProps> = ({
  logoUrl,
  title = 'Transport Organization Management System',
  subtitle = 'Transport Org · স্মার্ট পরিবহন ও কাউন্টার ম্যানেজমেন্ট',
}) => {
  const [logoFailed, setLogoFailed] = useState(false);

  return (
    <div className="min-h-[100dvh] relative overflow-hidden bg-[#f8fafc] dark:bg-[#060d1b] flex flex-col items-center justify-center text-slate-900 dark:text-slate-100 p-4 select-none">
      {/* Multi-Color (Red, Blue, Yellow, Green) Vector Graphics Backdrop */}
      <svg
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 w-full h-full pointer-events-none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="toms-vec-red" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#dc2626" stopOpacity="0.92" />
            <stop offset="100%" stopColor="#ef4444" stopOpacity="0.65" />
          </linearGradient>
          <linearGradient id="toms-vec-yellow" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#eab308" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#facc15" stopOpacity="0.7" />
          </linearGradient>
          <linearGradient id="toms-vec-green" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#16a34a" stopOpacity="0.92" />
            <stop offset="100%" stopColor="#22c55e" stopOpacity="0.65" />
          </linearGradient>
          <linearGradient id="toms-vec-blue" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#2563eb" stopOpacity="0.92" />
            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.65" />
          </linearGradient>
        </defs>

        {/* Subtle geometric coordinate grid */}
        <g className="stroke-slate-300/45 dark:stroke-slate-700/30" strokeWidth="1" fill="none">
          <path d="M0 180 H1440 M0 360 H1440 M0 540 H1440 M0 720 H1440" />
          <path d="M240 0 V900 M480 0 V900 M720 0 V900 M960 0 V900 M1200 0 V900" />
        </g>

        {/* Top-Left Sweeping 4-Color Vector Route Ribbons */}
        <path
          d="M-60,260 C180,220 340,80 560,-40 L340,-40 C190,60 80,145 -60,175 Z"
          fill="url(#toms-vec-red)"
        />
        <path
          d="M-60,335 C220,285 415,125 690,-40 L575,-40 C350,95 190,225 -60,268 Z"
          fill="url(#toms-vec-yellow)"
        />
        <path
          d="M-60,405 C265,345 485,170 815,-40 L710,-40 C435,140 230,290 -60,342 Z"
          fill="url(#toms-vec-green)"
          fillOpacity="0.88"
        />
        <path
          d="M-60,468 C310,398 555,215 930,-40 L835,-40 C505,180 275,350 -60,412 Z"
          fill="url(#toms-vec-blue)"
          fillOpacity="0.82"
        />

        {/* Bottom-Right Sweeping 4-Color Vector Route Ribbons */}
        <path
          d="M1500,640 C1260,680 1100,820 880,940 L1100,940 C1250,840 1360,755 1500,725 Z"
          fill="url(#toms-vec-blue)"
        />
        <path
          d="M1500,565 C1220,615 1025,775 750,940 L865,940 C1090,805 1250,675 1500,632 Z"
          fill="url(#toms-vec-green)"
        />
        <path
          d="M1500,495 C1175,555 955,730 625,940 L730,940 C1005,760 1210,610 1500,558 Z"
          fill="url(#toms-vec-yellow)"
          fillOpacity="0.9"
        />
        <path
          d="M1500,432 C1130,502 885,685 510,940 L605,940 C935,720 1165,550 1500,488 Z"
          fill="url(#toms-vec-red)"
          fillOpacity="0.82"
        />

        {/* Dynamic Vector Route Nodes */}
        <g fill="none" strokeWidth="2.5">
          <circle cx="240" cy="210" r="9" className="stroke-[#dc2626] fill-white dark:fill-[#060d1b]" />
          <circle cx="480" cy="120" r="8" className="stroke-[#eab308] fill-white dark:fill-[#060d1b]" />
          <circle cx="960" cy="780" r="8" className="stroke-[#16a34a] fill-white dark:fill-[#060d1b]" />
          <circle cx="1200" cy="690" r="9" className="stroke-[#2563eb] fill-white dark:fill-[#060d1b]" />
        </g>
      </svg>

      {/* Center Bevel Splash Card */}
      <div className="relative z-10 w-full max-w-sm rounded-3xl overflow-hidden bg-white/95 dark:bg-[#0e1b33]/95 backdrop-blur-md border border-slate-200/90 dark:border-[#2a477d] shadow-[0_18px_45px_rgba(15,23,42,0.12)] dark:shadow-[0_18px_45px_rgba(2,6,23,0.75)] text-center">
        {/* Crisp 4-Color Vector Header Bar (Red · Yellow · Green · Blue) */}
        <div className="grid grid-cols-4 h-2 w-full">
          <div className="bg-[#dc2626]" />
          <div className="bg-[#eab308]" />
          <div className="bg-[#16a34a]" />
          <div className="bg-[#2563eb]" />
        </div>

        <div className="px-6 py-7 flex flex-col items-center">
          <div className="w-20 h-20 rounded-2xl p-1.5 bg-[#f8fafc] dark:bg-[#152647] border border-slate-200 dark:border-[#4163a1] shadow-sm mb-4 flex items-center justify-center overflow-hidden">
            {!logoFailed ? (
              <img
                src={logoUrl}
                alt={title}
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
                className="w-full h-full rounded-xl object-contain"
              />
            ) : (
              <svg viewBox="0 0 64 64" className="w-12 h-12" aria-hidden="true">
                <rect x="6" y="14" width="52" height="32" rx="8" fill="#2563eb" />
                <rect x="11" y="19" width="18" height="12" rx="3" fill="#eab308" />
                <rect x="33" y="19" width="20" height="12" rx="3" fill="#16a34a" />
                <circle cx="19" cy="48" r="5" fill="#dc2626" />
                <circle cx="45" cy="48" r="5" fill="#dc2626" />
              </svg>
            )}
          </div>

          <h1 className="text-base sm:text-lg font-black text-slate-950 dark:text-white tracking-tight leading-snug text-balance">
            {title}
          </h1>

          <p className="mt-1.5 text-[11.5px] font-bold text-slate-600 dark:text-slate-300 leading-relaxed">
            {subtitle}
          </p>

          {/* 4-Color Vector Progress Indicator */}
          <div className="mt-5 w-44 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full w-full animate-pulse"
              style={{
                background: 'linear-gradient(90deg, #dc2626 0%, #eab308 34%, #16a34a 67%, #2563eb 100%)',
              }}
            />
          </div>
          <span className="mt-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            সিস্টেম লোড হচ্ছে...
          </span>
        </div>
      </div>
    </div>
  );
};
