import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initBrandAssetSync } from './utils/brandAssets.ts';

// Capture beforeinstallprompt globally before React mounts (e.g. on LoginPage)
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    (window as any).__deferredPwaPrompt = e;
    window.dispatchEvent(new CustomEvent('vms-pwa-prompt-ready'));
  });

  window.addEventListener('appinstalled', () => {
    (window as any).__deferredPwaPrompt = null;
  });

  // Sync brand icons, favicons & manifest version across all devices immediately
  initBrandAssetSync();

  // Register Service Worker with updateViaCache: 'none' so icon/manifest updates propagate automatically
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .then((reg) => {
          reg.update().catch(() => {});
        })
        .catch((err) => {
          console.warn('PWA registration:', err);
        });
    });
  }

  // Case A Google Maps Demo Key quota defense
  (window as any).gm_authFailure = () => {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  };

  const originalConsoleError = console.error.bind(console);
  console.error = (...args: any[]) => {
    try {
      const msg = args.map((a) => String(a ?? '')).join(' ');
      if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceededError')) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
    } catch {}
    originalConsoleError(...args);
  };
}

createRoot(document.getElementById('root')!).render(<App />);
